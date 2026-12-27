import test from "node:test";
import assert from "node:assert/strict";
import {
  initial,
  favorites,
  profileSchema,
  cart,
  safe,
  preview,
  place,
  edit,
  track,
  status,
  search,
  travel,
  restrict,
  merge,
  type Rules,
} from "../server/commerce.js";
import {
  requestRules,
  firstTool,
  conflictIn,
  hasCount,
} from "../server/agent.js";
import restaurants from "../twiggy_genie_v1/restaurants.json" with { type: "json" };
import dishes from "../twiggy_genie_v1/dishes.json" with { type: "json" };
const profile = profileSchema.parse({
  city: "Bengaluru",
  budget: 500,
  diet: "veg",
  allergens: [],
});
const sample = () => {
  const s = initial(profile);
  edit(s, "D0001", 1, true);
  return s;
};
test("catalogue cardinality, IDs and preparation + travel", () => {
  assert.equal(new Set(restaurants.map((v) => v.id)).size, 120);
  assert.equal(new Set(dishes.map((d) => d.id)).size, 3000);
  assert.ok(
    restaurants.every(
      (r) => dishes.filter((d) => d.restaurant_id === r.id).length === 25,
    ),
  );
  const r = restaurants[0];
  assert.equal(travel(r, { ...profile, lat: r.lat, lng: r.lng }), 0);
  assert.equal(cart(sample()).eta_minutes, 10 + travel(r, profile));
  const list = search(sample(), {
    min_rating: 4,
    max_price: 350,
    min_spice: 4,
    max_spice: 4,
    cuisine: "south",
    max_eta: 60,
  }).restaurants;
  assert.ok(
    list.length &&
      list.every(
        (r) =>
          r.rating >= 4 &&
          r.dishes.every(
            (d) => d.spice_level === 4 && d.eta_minutes <= 60 && d.price <= 350,
          ),
      ),
  );
});
test("diet label queries filter actual menu fields, respecting stricter profile", () => {
  const s = sample();
  const matches = search(s, {
    query: "Jain",
    allergens: ["gluten"],
  }).restaurants.flatMap((r) => r.dishes);
  assert.ok(matches.length > 0);
  assert.ok(
    matches.every(
      (d) =>
        d.veg_type === "veg" &&
        d.jain_friendly &&
        !d.allergens.includes("gluten"),
    ),
  );
  assert.ok(
    search(s, { query: "nonveg" })
      .restaurants.flatMap((r) => r.dishes)
      .every((d) => d.veg_type === "veg"),
  );
});
test("diet matrix and stronger only restriction merge", () => {
  for (const [diet, expect] of Object.entries({
    veg: [true, false, true, false],
    jain: [false, false, true, false],
    eggetarian: [true, false, true, true],
    nonveg: [true, true, true, true],
  })) {
    const r = { diet } as Rules;
    assert.deepEqual(
      [0, 1, 2, 158].map((i) => safe(dishes[i], r)),
      expect,
    );
    assert.deepEqual(
      [0, 1, 2, 158].map((i) => safe(dishes[i], merge(r, { diet: "nonveg" }))),
      expect,
    );
  }
  assert.equal(
    safe({ ...dishes[1], jain_friendly: true }, { diet: "jain" }),
    false,
  );
});
test("normalized exclusions, unknown allergen and absent labels fail closed", () => {
  for (const x of ["Tree Nuts", "tree_nut", "tree-nuts"])
    assert.equal(safe(dishes[2], { allergens: [x] }), false);
  for (const x of ["PEANUTS", "peanut", "groundnuts"])
    assert.equal(safe(dishes[9], { allergens: [x] }), false);
  assert.equal(safe({ ...dishes[0], allergens: null as any }, {}), false);
  assert.equal(safe(dishes[0], { allergens: ["unknown"] }), false);
  assert.ok(safe(dishes[0], { allergens: ["peanut"] }));
});
test("quantity evidence excludes budgets and times, ingredient conflicts exclude negations", () => {
  assert.equal(hasCount("a mild meal under 50 in 30 minutes"), false);
  assert.ok(hasCount("two meals under 800"));
  assert.ok(hasCount("10 portions"));
  assert.equal(conflictIn("prawn curry", ["shellfish"]), "shellfish");
  assert.equal(conflictIn("food without peanuts", ["peanut"]), undefined);
  assert.equal(conflictIn("gluten-free lunch", ["gluten"]), undefined);
  assert.equal(conflictIn("egg fried rice", ["egg"]), "egg");
});
test("only an unambiguous single-line edit chooses the quantity tool", () => {
  assert.equal(firstTool("make it two", 0), undefined);
  assert.equal(firstTool("make it two", 1), "set_quantity");
  assert.equal(firstTool("subtract 2 servings", 2), undefined);
  assert.equal(firstTool("remove one", 1), "set_quantity");
  assert.equal(firstTool("make it two pizzas", 1), undefined);
  assert.equal(firstTool("double it", 1), "set_quantity");
});
test("natural language budgets and cart-wide strengthening", () => {
  assert.equal(requestRules("under ₹1,000 in 30 minutes").max_total, 999);
  assert.equal(requestRules("under 30 minutes").max_total, undefined);
  assert.deepEqual(
    requestRules("vegetarian without dairy, no peanuts").allergens,
    ["peanut", "dairy"],
  );
  const s = sample();
  restrict(s, { max_total: 500 });
  restrict(s, { max_total: 1000 });
  assert.throws(() => edit(s, "D0001", 1, true), /maximum/);
});
test("expired, altered and closed at placement", () => {
  for (const change of ["expiry", "price", "profile", "restaurant"]) {
    const s = sample(),
      p = preview(s);
    try {
      if (change === "expiry") s.preview!.expires_at = 0;
      if (change === "price") dishes[0].price++;
      if (change === "profile") s.profile = { ...profile, budget: 800 };
      if (change === "restaurant") restaurants[0].is_open = false;
      assert.throws(() => place(s, p.confirmation_id));
      assert.equal(s.orders.length, 0);
    } finally {
      dishes[0].price = 343;
      restaurants[0].is_open = true;
    }
  }
});
test("preference memory only uses own compatible delivered meals", () => {
  const s = sample();
  place(s, preview(s).confirmation_id);
  assert.equal(favorites(s).length, 0);
  s.orders[0].placed_at -= 130000;
  assert.equal(favorites(s)[0].id, "D0001");
  assert.equal(favorites(sample()).length, 0);
  s.profile = { ...s.profile, diet: "jain" };
  assert.equal(favorites(s).length, 0);
  s.profile = profile;
  s.orders[0].cancelled = true;
  assert.equal(favorites(s).length, 0);
});
test("lifecycle is derived from persisted placement after reload", () => {
  const s = sample();
  place(s, preview(s).confirmation_id);
  const restored = JSON.parse(JSON.stringify(s));
  const o = restored.orders[0];
  for (const [ms, value] of [
    [0, "PLACED"],
    [16000, "ACCEPTED"],
    [46000, "PREPARING"],
    [91000, "OUT_FOR_DELIVERY"],
    [121000, "DELIVERED"],
  ] as const) {
    o.placed_at = Date.now() - ms;
    assert.equal(status(o).status, value);
    if (ms >= 45000) assert.throws(() => track(restored, o.order_id, true));
  }
});
