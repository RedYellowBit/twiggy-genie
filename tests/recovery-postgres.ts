import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { randomUUID } from "node:crypto";
import { profileSchema, Problem } from "../server/commerce.js";
import { checkoutEvents, reconcile, operationId } from "../server/receipts.js";
import { create, transact, logout } from "../server/store.js";
import { execute } from "../server/http.js";
import { once } from "node:events";
import { connect } from "../server/mcp.js";
import { executor } from "../server/tools.js";
import { dispatchResponses } from "../server/stream-tools.js";
import app from "../api/index.js";
import { events } from "./responses-fixture.js";

const url = new URL(process.env.TWIGGY_TEST_DB || "about:blank");
assert(
  url.hostname === "127.0.0.1" &&
    url.pathname === "/twiggy_test" &&
    !url.search &&
    url.protocol === "postgresql:" &&
    process.env.DATABASE_URL === url.href,
);
const profile = profileSchema.parse({
  city: "Bengaluru",
  diet: "veg",
  budget: 500,
  allergens: [],
});
async function setup() {
  const { token } = await create(profile);
  await execute(token, "add_to_cart", { dish_id: "D0001", quantity: 1 });
  const { confirmation_id } = (await execute(
    token,
    "preview_order",
    {},
  )) as any;
  const args = { operation_id: operationId(confirmation_id), confirmation_id };
  const submit = () => execute(token, "place_order", args);
  const count = () => transact(token, (s) => s.orders.length, false);
  return { token, args, submit, count };
}
const trace: any[] = [];
checkoutEvents.subscribe((e) => trace.push(e));
{
  const { token, args, submit, count } = await setup();
  await assert.rejects(
    execute(token, "place_order", { ...args, confirmation_id: "a".repeat(43) }),
    /Invalid or expired/,
  );
  assert.equal(await count(), 0);
  trace.length = 0;
  const receipts = await Promise.all(Array.from({ length: 16 }, submit));
  for (const r of receipts) assert.deepEqual(r, receipts[0]);
  assert.equal(await count(), 1);
  assert.equal(trace.filter((t) => t.decision === "execute").length, 1);
  assert.equal(trace.filter((t) => t.decision === "replay").length, 15);
  await assert.rejects(
    execute(token, "place_order", { ...args, approve_over_budget: true }),
    { status: 409 },
  );
  const other = await setup();
  await assert.rejects(
    execute(other.token, "place_order", args),
    /Invalid or expired/,
  );
  assert.equal(await other.count(), 0);
  await logout(token);
  await assert.rejects(submit(), { status: 401 });
  console.log("PASS concurrent 16, conflict, cross-account isolation, logout");
}
async function worker(token: string, args: unknown, crash?: string) {
  const proc = fork(new URL("./checkout-worker.ts", import.meta.url), [], {
    execArgv: ["--import", "tsx"],
    timeout: 15000,
  });
  let response: any;
  proc.on("message", (m) => (response = m));
  const exit = once(proc, "exit");
  proc.send({ token, args, crash });
  const [code] = await exit;
  assert.equal(code, crash ? 72 : 0);
  return response;
}
for (const state of ["claimed", "completed"]) {
  const { token, args, count, submit } = await setup();
  assert.equal(await worker(token, args, state), undefined);
  assert.equal(await count(), state === "claimed" ? 0 : 1);
  const recovered = await worker(token, args);
  assert.ok(recovered.order.order_id);
  assert.deepEqual(await submit(), recovered);
  assert.equal(await count(), 1);
  console.log("PASS process exit at", state, "and fresh worker recovery");
}
{
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + (server.address() as any).port;
  const { token } = await create(profile);
  const client = await connect(base, token);
  try {
    const turn = randomUUID();
    let attempts = 0;
    const proxy = {
      callTool: async (...a: Parameters<typeof client.callTool>) => {
        const r = await client.callTool(...a);
        if (!attempts++) throw Error("timeout after cart change");
        return r;
      },
    };
    for (const callId of ["first", "provider-retry"]) {
      const dispatch = executor(
        proxy,
        new AbortController().signal,
        () => {},
        turn,
      );
      for (const out of await dispatchResponses(
        events(callId),
        new Set(["add_to_cart", "view_cart"]),
        dispatch,
      )) {
        assert.equal(out.isError, false);
        assert.equal(out.data.items[0].quantity, 1);
      }
    }
    assert.equal(attempts, 5);
    const { confirmation_id } = (await execute(
      token,
      "preview_order",
      {},
    )) as any;
    const confirm = () =>
      fetch(base + "/api/confirm", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ confirmation_id }),
      });
    const first = await confirm();
    assert.equal(first.status, 200);
    const replay = await confirm();
    assert.equal(replay.status, 200);
    assert.deepEqual(await replay.json(), await first.json());
    assert.equal(await transact(token, (s) => s.orders.length, false), 1);
    console.log(
      "PASS interleaved Responses to MCP, cart timeout, new provider ID, browser confirmation replay",
    );
  } finally {
    await client.close();
    server.close();
  }
}
{
  const { submit, count, args, token } = await setup();
  trace.length = 0;
  let attempts = 0,
    original: unknown;
  const result = await reconcile(args.operation_id, async () => {
    const r = await submit();
    if (!attempts++) {
      original = r;
      throw new DOMException("lost reply", "TimeoutError");
    }
    return r;
  });
  assert.deepEqual(result, original);
  assert.equal(await count(), 1);
  assert.deepEqual(
    trace.map((e) => e.decision),
    ["execute", "return", "retry_same_id", "replay"],
  );
  for (const secret of [token, args.confirmation_id, args.operation_id])
    assert(!JSON.stringify(trace).includes(secret));
  const evidence = JSON.stringify({
    trace,
    attempts,
    orders: await count(),
    sameReceipt: true,
  });
  console.log(evidence);
  if (process.env.TWIGGY_TRACE === "1") {
    const fs = await import("node:fs/promises");
    await fs.mkdir("tmp", { recursive: true });
    await fs.writeFile("tmp/recovery.json", evidence);
  }
  let tries = 0;
  await assert.rejects(
    reconcile(args.operation_id, async () => {
      tries++;
      throw new Problem("denied", 403);
    }),
    { status: 403 },
  );
  assert.equal(tries, 1);
}
