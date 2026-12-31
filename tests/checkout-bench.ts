import assert from "node:assert/strict";
import { profileSchema } from "../server/commerce.js";
import { execute, inputs } from "../server/http.js";
import { create, transact } from "../server/store.js";
import { randomUUID } from "node:crypto";

const url = new URL(process.env.TWIGGY_TEST_DB || "about:blank");
assert(
  url.hostname === "127.0.0.1" &&
    url.pathname === "/twiggy_test" &&
    !url.search &&
    url.protocol === "postgresql:" &&
    process.env.DATABASE_URL === url.href,
);
const variants =
  "operation_id" in inputs.place_order.shape ? [false, true] : [false];
function sample() {
  return {
    times: [] as number[],
    repeats: [] as number[],
    recovered: 0,
    duplicates: 0,
  };
}
const results = [sample(), sample()];
for (let i = -5; i < 50; i++) {
  for (const enabled of i % 2 ? variants : [...variants].reverse()) {
    const series = results[Number(enabled)];
    const { times, repeats } = series;

    const { token } = await create(
      profileSchema.parse({
        city: "Bengaluru",
        diet: "veg",
        budget: 500,
        allergens: [],
      }),
    );
    await execute(token, "add_to_cart", { dish_id: "D0001", quantity: 1 });
    const { confirmation_id } = (await execute(
      token,
      "preview_order",
      {},
    )) as any;
    const payload = {
      confirmation_id,
      ...(enabled ? { operation_id: randomUUID() } : {}),
    };
    const order = () => execute(token, "place_order", payload);
    const a = performance.now();
    const receipt = await order();
    const b = performance.now();
    // The harness sees the committed result but the simulated caller loses it.
    const retry = await order().catch((e) => {
      assert.match(e.message, /Invalid or expired confirmation/);
      return null;
    });
    const c = performance.now();
    const count = await transact(token, (s) => s.orders.length, false);
    assert.equal(count, 1);
    if (i < 0) continue;
    if (retry) {
      assert.deepEqual(retry, receipt);
      series.recovered++;
    }
    series.duplicates += count - 1;
    times.push(b - a);
    repeats.push(c - b);
  }
}
function stats(v: number[]) {
  v.sort((a, b) => a - b);
  return [v[24], v[47]].map((n) => Number(n.toFixed(3)));
}
for (const enabled of variants) {
  const { times, repeats, recovered, duplicates } = results[Number(enabled)];
  console.log({
    enabled,
    recovered,
    duplicates,
    first_ms: stats(times),
    retry_ms: stats(repeats),
  });
  assert.equal(recovered, enabled ? 50 : 0);
}
