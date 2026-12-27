import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import app from "../api/index.js";
import { randomUUID } from "node:crypto";
process.env.SQLITE_FILE = ":memory:";
test("signup, session rotation, profile invalidation, isolation and logout", async (t) => {
  const http = app.listen(0, "127.0.0.1");
  await once(http, "listening");
  t.after(() => http.close());
  const base =
    "http://127.0.0.1:" + (http.address() as { port: number }).port + "/api/";
  const credentials = {
    email: randomUUID() + "@example.org",
    password: randomUUID(),
  };
  const profile = {
    diet: "veg",
    city: "Bengaluru",
    allergens: [],
    budget: 500,
  };
  let token = "";
  async function call(path: string, body?: unknown, code = 200) {
    const r = await fetch(base + path, {
      method: path === "profile" ? "PUT" : body ? "POST" : "GET",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    assert.equal(r.status, code, path);
    return r.json();
  }
  await call("eval/token", { ...profile, diet: "anything" }, 400);
  const first = await call("signup", { ...credentials, profile });
  token = first.token;
  await call("commerce/add_to_cart", { dish_id: "D0001" });
  await call("login", { ...credentials, password: randomUUID() }, 401);
  const logged = await call("login", credentials);
  await call("me", undefined, 401);
  token = logged.token;
  assert.equal((await call("me")).cart.total, 343);
  const { confirmation_id } = await call("commerce/preview_order", {});
  await call("profile", { ...profile, diet: "jain" });
  await call("commerce/place_order", { confirmation_id }, 400);
  assert.equal((await call("me")).cart.total, 0);
  await call("commerce/add_to_cart", { dish_id: "D0003" });
  const next = await call("commerce/preview_order", {});
  const { order } = await call("confirm", {
    confirmation_id: next.confirmation_id,
  });
  const feed = await fetch(base + "order-events", {
    headers: { Authorization: "Bearer " + token },
  });
  const reader = feed.body!.pipeThrough(new TextDecoderStream()).getReader();
  assert.match((await reader.read()).value!, /PLACED/);
  await call("commerce/cancel_order", { order_id: order.order_id });
  assert.match((await reader.read()).value!, /CANCELLED/);
  await reader.cancel();
  await call("logout", {});
  await call("me", undefined, 401);
});
