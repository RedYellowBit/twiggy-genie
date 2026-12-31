import test from "node:test";
import assert from "node:assert/strict";
import { create, transact } from "../server/store.js";
import { execute } from "../server/http.js";
import { profileSchema } from "../server/commerce.js";
import { operationId } from "../server/receipts.js";
process.env.SQLITE_FILE = ":memory:";

test("a replayed challenge cannot skip the second customer confirmation", async () => {
  const { token } = await create(
    profileSchema.parse({
      city: "Bengaluru",
      diet: "veg",
      allergens: [],
      budget: 500,
    }),
  );
  await execute(token, "add_to_cart", { dish_id: "D0001", quantity: 7 });
  const { confirmation_id } = (await execute(
    token,
    "preview_order",
    {},
  )) as any;
  const args = {
    confirmation_id,
    operation_id: operationId(confirmation_id),
    approve_over_budget: true,
  };
  const call = (args: unknown) =>
    execute(token, "place_order", args) as Promise<any>;
  const challenge = await call(args);
  assert(challenge.requires_additional_confirmation);
  assert.deepEqual(await call(args), challenge);
  await assert.rejects(call({ ...args, additional_confirmation: true }), {
    status: 409,
  });
  assert.equal(await transact(token, (s) => s.orders.length, false), 0);
  const next = {
    confirmation_id: challenge.confirmation_id,
    operation_id: operationId(challenge.confirmation_id),
    approve_over_budget: true,
  };
  await assert.rejects(call(next), /second explicit/);
  const approved = { ...next, additional_confirmation: true };
  const result = await call(approved);
  assert(result.order.order_id);
  assert.deepEqual(await call(approved), result);
  assert.equal(await transact(token, (s) => s.orders.length, false), 1);
});
