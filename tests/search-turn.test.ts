import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import app from "../api/index.js";
import { completion } from "../server/model.js";
import { search, initial, profileSchema } from "../server/commerce.js";

process.env.SQLITE_FILE = ":memory:";
process.env.GROQ_API_KEY = "dummy-test-only";
delete process.env.LLM_API_KEY;
delete process.env.LLM_MODEL;

function stream(delta: unknown) {
  return new Response(
    "data: " +
      JSON.stringify({ choices: [{ delta }] }) +
      "\n\ndata: [DONE]\n\n",
    { headers: { "Content-Type": "text/event-stream" } },
  );
}
test("inventory audit with unchanged profiles and open kitchens", () => {
  for (const [city, query, expected] of [
    ["Pune", "paneer biryani", false],
    ["Delhi", "chicken biryani", false],
    ["Pune", "chicken biryani", false],
    ["Mumbai", "dessert", false],
    ["Hyderabad", "dessert", false],
    ["Delhi", "jain", true],
    ["Bengaluru", "jain", true],
    ["Mumbai", "chinese", false],
    ["Pune", "chinese", false],
    ["Hyderabad", "chinese", false],
  ] as const) {
    const profile = profileSchema.parse({
      city,
      diet:
        query.startsWith("chicken") ||
        (city === "Hyderabad" && query === "chinese")
          ? "nonveg"
          : query === "jain"
            ? "jain"
            : "veg",
      allergens: [
        query === "jain" ? "gluten" : query === "chinese" ? "soy" : "tree_nut",
      ].filter(() => !query.includes("biryani")),
      budget: 2000,
    });
    const found = search(initial(profile), {
      query,
      max_price: query === "dessert" ? 149 : undefined,
    }).restaurants;
    assert.equal(found.length > 0, expected, city + " " + query);
  }
});
test("real MCP search broadens only category and never adds a substitute", async (t) => {
  const http = app.listen(0, "127.0.0.1");
  await once(http, "listening");
  t.after(() => http.close());
  const url =
    "http://127.0.0.1:" + (http.address() as { port: number }).port + "/api/";
  const fetchReal = globalThis.fetch;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  const post = (path: string, data: unknown) =>
    fetchReal(url + path, {
      headers,
      method: "POST",
      body: JSON.stringify(data),
    });
  headers.Authorization =
    "Bearer " +
    (
      await (
        await post("eval/token", {
          city: "Delhi",
          diet: "veg",
          allergens: ["peanuts"],
          budget: 450,
        })
      ).json()
    ).token;
  const requests: any[] = [];
  t.mock.method(globalThis, "fetch", async (input: any, init: any) => {
    if (!String(input).startsWith("https://api.groq.com/"))
      return fetchReal(input, init);
    requests.push(JSON.parse(init.body));
    return requests.length === 1
      ? stream({
          tool_calls: [
            {
              index: 0,
              id: "demo",
              function: {
                name: "search_restaurants",
                arguments: JSON.stringify({
                  cuisine: "Icelandic",
                  max_price: 350,
                  allergens: ["soy"],
                  max_spice: 3,
                }),
              },
            },
          ],
        })
      : stream({ content: "No matching kitchen. Would another cuisine work?" });
  });
  const events = (
    await (
      await post("chat", { message: "Find mild Icelandic food with no soy." })
    ).text()
  )
    .split("\n")
    .filter((l) => l.startsWith("data: "))
    .map((l) => JSON.parse(l.slice(6)));
  assert.equal(events.at(-1).event, "done");
  assert.equal(requests.length, 2);
  assert.equal(requests[1].tools, undefined);
  const calls = events.filter((x) => x.event === "call");
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].data.args, {
    max_price: 350,
    allergens: ["soy"],
    max_spice: 3,
    limit: 2,
  });
  const dishes = events
    .filter((x) => x.event === "result")
    .at(-1)
    .data.data.restaurants.flatMap((r: any) => r.dishes);
  assert.ok(
    dishes.length &&
      dishes.every(
        (d: any) =>
          d.price <= 350 &&
          d.spice_level <= 3 &&
          !d.allergens.some((x: string) => ["peanut", "soy"].includes(x)),
      ),
  );
  const result = JSON.parse(requests[1].messages.at(-1).content);
  const tuple = result.alternatives[0][4][0];
  assert.equal(tuple[0], dishes[0].id);
  assert.deepEqual(tuple.slice(6), [
    dishes[0].veg_type,
    dishes[0].jain_friendly,
    dishes[0].allergens,
  ]);
  assert.ok(
    result.excluded.includes("soy") && result.excluded.includes("peanut"),
  );
  const state = await (await fetchReal(url + "me", { headers })).json();
  assert.deepEqual(state.cart.items, []);
  assert.equal(state.orders.length, 0);
});
test("long Groq cooldown suppresses further primary calls while explicit model pin stays authoritative", async (t) => {
  const models: string[] = [];
  t.mock.method(globalThis, "fetch", async (_: unknown, init: any) => {
    models.push(JSON.parse(init.body).model);
    return models.length === 1
      ? new Response("{}", { status: 429, headers: { "retry-after": "900" } })
      : stream({ content: "test" });
  });
  for (let i = 0; i < 3; i++) {
    if (i === 2) process.env.LLM_MODEL = "openai/gpt-oss-120b";
    await completion([], [], () => {}, AbortSignal.timeout(2000));
  }
  assert.deepEqual(models, [
    "openai/gpt-oss-120b",
    "openai/gpt-oss-20b",
    "openai/gpt-oss-20b",
    "openai/gpt-oss-120b",
  ]);
});

test("malformed second call prevents dispatch of the whole batch", async (t) => {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const url = "http://127.0.0.1:" + (server.address() as {port: number}).port + "/api/";
  const local = globalThis.fetch;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const post = (path: string, data: unknown) =>
    local(url + path, { headers, method: "POST", body: JSON.stringify(data) });
  const session = await post("eval/token", {
    city: "Delhi", diet: "veg", allergens: [], budget: 450,
  });
  headers.Authorization = "Bearer " + (await session.json()).token;
  t.mock.method(globalThis, "fetch", async (input: any, init: any) => {
    if (String(input).startsWith("http://127.0.0.1:")) return local(input, init);
    return stream({ tool_calls: [
      { index: 0, id: "a", function: { name: "view_cart", arguments: "{}" } },
      { index: 1, id: "b", function: { name: "add_to_cart", arguments: "{}" } },
    ] });
  });
  const events = await (await post("chat", { message: "Show my cart" })).text();
  assert.match(events, /Invalid tool arguments/);
  assert.doesNotMatch(events, /"event":"call"/);
});
