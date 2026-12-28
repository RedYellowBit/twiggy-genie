import assert from "node:assert/strict";
import { profileSchema } from "../server/commerce.js";

const url = new URL(process.env.TWIGGY_TEST_DB || "about:blank");
assert.ok(["127.0.0.1", "localhost"].includes(url.hostname) &&
  url.pathname === "/twiggy_test" && url.protocol === "postgresql:" && !url.search);
process.env.DATABASE_URL = url.href;
const { create, transact } = await import("../server/store.js");
const { token } = await create(profileSchema.parse({
  city: "Bengaluru", diet: "veg", allergens: [], budget: 500,
}));
const start = performance.now();
await Promise.all(Array.from({length: 16}, () => transact(token, s => ++s.version)));
await assert.rejects(transact(token, s => {
  s.version = 999;
  throw Error("rollback");
}), /rollback/);
assert.equal(await transact(token, s => s.version, false), 16);
const results = await Promise.allSettled([1,2].map(() => transact(token, s => {
  if (s.version !== 16) throw Error("stale");
  return ++s.version;
})));
assert.equal(results.filter(r => r.status === "fulfilled").length, 1);
assert.equal(await transact(token, s => s.version, false), 17);
const elapsed = Math.round(performance.now()-start);
const { Client } = (await import("pg")).default;
const blocker = new Client({ connectionString: url.href });
await blocker.connect();
try {
  await blocker.query("BEGIN");
  await blocker.query("LOCK TABLE genie_accounts IN ACCESS EXCLUSIVE MODE");
  await assert.rejects(transact(token, s => ++s.version), { code: "55P03" });
} finally {
  await blocker.query("ROLLBACK");
  await blocker.end();
}
assert.equal(await transact(token, s => ++s.version), 18);
console.log("postgres lock timeout and recovery passed");
console.log("postgres 16 increments + rollback + competing updates passed in", elapsed, "ms");
