import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import app from "../api/index.js";
import { connect } from "../server/mcp.js";
process.env.SQLITE_FILE = ":memory:";
test("Streamable HTTP, discovery, owner isolation and atomic checkout", async (t) => {
  const http = app.listen(0, "127.0.0.1");
  await once(http, "listening");
  t.after(() => http.close());
  const base = "http://127.0.0.1:" + (http.address() as { port: number }).port;
  for (const auth of ["", "Bearer " + "x".repeat(43)])
    assert.equal(
      (
        await fetch(base + "/mcp", {
          method: "POST",
          headers: { Authorization: auth },
        })
      ).status,
      401,
    );
  async function fresh() {
    const r = await fetch(base + "/api/eval/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        diet: "veg",
        city: "Bengaluru",
        budget: 500,
        allergens: ["peanut"],
      }),
    });
    const payload = await r.json();
    assert.deepEqual(Object.keys(payload), ["token"]);
    const client = await connect(base, payload.token);
    t.after(() => client.close());
    assert.equal((await client.listTools()).tools.length, 9);
    return async (
      name: string,
      args: Record<string, unknown> = {},
      bad = false,
    ) => {
      const r = await client.callTool({ name, arguments: args });
      assert.equal(!!r.isError, bad, JSON.stringify(r.content).slice(0, 250));
      return r.structuredContent as any;
    };
  }
  const a = await fresh(),
    b = await fresh();
  assert.ok((await a("get_menu", { restaurant_id: "R001" })).dishes.length);
  await a("add_to_cart", { dish_id: "D0001", quantity: 1 });
  assert.equal((await b("view_cart")).total, 0);
  const { confirmation_id } = await a("preview_order");
  await b("place_order", { confirmation_id }, true);
  const pair = await Promise.allSettled([
    a("place_order", { confirmation_id }),
    a("place_order", { confirmation_id }),
  ]);
  assert.equal(pair.filter((x) => x.status === "fulfilled").length, 1);
  const order_id = (
    pair.find((x) => x.status === "fulfilled") as PromiseFulfilledResult<any>
  ).value.order.order_id;
  await a("place_order", { confirmation_id }, true);
  await b("track_order", { order_id }, true);
  await b("cancel_order", { order_id }, true);
  assert.equal(
    (await a("cancel_order", { order_id })).order.status,
    "CANCELLED",
  );
});
