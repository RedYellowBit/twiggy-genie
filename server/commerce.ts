import { randomBytes } from "node:crypto";
import { z } from "zod";
import restaurants from "../twiggy_genie_v1/restaurants.json" with { type: "json" };
import dishes from "../twiggy_genie_v1/dishes.json" with { type: "json" };

export const centers = {
  Bengaluru: [12.9716, 77.5946],
  Mumbai: [19.076, 72.8777],
  Delhi: [28.6139, 77.209],
  Hyderabad: [17.385, 78.4867],
  Chennai: [13.0827, 80.2707],
  Pune: [18.5204, 73.8567],
};
export const city = z.enum(Object.keys(centers) as (keyof typeof centers)[]);
export const diet = z.enum(["veg", "jain", "eggetarian", "nonveg"]);
export const money = z.int().positive().max(1000000);
export function normalize(x: string) {
  const key = x
    .toLowerCase()
    .replace(/[\s_-]/g, "")
    .replace(/s$/, "");
  return (
    (
      {
        treenut: "tree_nut",
        cashew: "tree_nut",
        almond: "tree_nut",
        walnut: "tree_nut",
        groundnut: "peanut",
        milk: "dairy",
        soya: "soy",
        prawn: "shellfish",
        shrimp: "shellfish",
        wheat: "gluten",
      } as Record<string, string>
    )[key] ?? key
  );
}
export const allergens = z.array(z.string().trim().min(1).max(40)).max(24);
export const profileSchema = z
  .strictObject({
    city,
    diet,
    allergens,
    budget: money,
    address: z.string().trim().min(1).max(250).optional(),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
  })
  .refine(
    (p) => (p.lat === undefined) === (p.lng === undefined),
    "Supply both coordinates",
  )
  .transform((p) => {
    const [lat, lng] = centers[p.city];
    return {
      ...p,
      address: p.address ?? p.city + " centre",
      lat: p.lat ?? lat,
      lng: p.lng ?? lng,
      allergens: p.allergens.map(normalize),
    };
  });
export type Profile = z.infer<typeof profileSchema>;
export const restrictions = {
  diet: diet.optional(),
  allergens: allergens.optional(),
  max_total: money.optional(),
};
export type Rules = z.infer<ReturnType<typeof ruleSchema>>;
function ruleSchema() {
  return z.object(restrictions);
}
export const filterSchema = z.strictObject({
  ...restrictions,
  city: city.optional(),
  query: z.string().max(80).optional(),
  cuisine: z.string().max(60).optional(),
  min_price: money.optional(),
  max_price: money.optional(),
  min_rating: z.number().min(0).max(5).optional(),
  min_spice: z.int().min(1).max(5).optional(),
  max_spice: z.int().min(1).max(5).optional(),
  max_eta: z.int().positive().optional(),
  limit: z.int().min(1).max(20).optional(),
});
type Filter = z.infer<typeof filterSchema>;
type Dish = (typeof dishes)[number];
type Restaurant = Omit<(typeof restaurants)[number], "description">;
const byId = new Map(dishes.map((d) => [d.id, d]));
const venues = new Map(restaurants.map((r) => [r.id, r]));
const menus = new Map(
  restaurants.map((r) => [
    r.id,
    dishes.filter((d) => d.restaurant_id === r.id),
  ]),
);
export const secret = () => randomBytes(32).toString("base64url");
export class Problem extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}
export function ensure(ok: unknown, message: string, status = 400): asserts ok {
  if (!ok) throw new Problem(message, status);
}
export function initial(profile: Profile) {
  return {
    profile,
    version: 0,
    cart: {} as Record<string, number>,
    rules: {} as Rules,
    orders: [] as Order[],
    messages: [] as { role: "user" | "assistant"; content: string }[],
    preview: null as null | {
      id: string;
      expires_at: number;
      snapshot: string;
      challenge: boolean;
    },
    busyUntil: 0,
  };
}
export type State = ReturnType<typeof initial>;
export function invalidate(s: State) {
  s.version++;
  s.preview = null;
}
export function merge(a: Rules, b: Rules): Rules {
  const rank = ["nonveg", "eggetarian", "veg", "jain"] as const;
  return {
    diet: rank[
      Math.max(
        rank.indexOf(a.diet ?? "nonveg"),
        rank.indexOf(b.diet ?? "nonveg"),
      )
    ],
    allergens: [
      ...new Set(
        [...(a.allergens ?? []), ...(b.allergens ?? [])].map(normalize),
      ),
    ],
    max_total:
      Math.min(a.max_total ?? Infinity, b.max_total ?? Infinity) === Infinity
        ? undefined
        : Math.min(a.max_total ?? Infinity, b.max_total ?? Infinity),
  };
}
export function safe(d: Dish, r: Rules) {
  if (
    !Array.isArray(d.allergens) ||
    d.allergens.some((x) => typeof x !== "string" || !x.trim())
  )
    return false;
  if (r.diet === "jain" && (!d.jain_friendly || d.veg_type !== "veg"))
    return false;
  if (
    (r.diet === "veg" && d.veg_type !== "veg") ||
    (r.diet === "eggetarian" && d.veg_type === "nonveg")
  )
    return false;
  const listed = d.allergens.map(normalize);
  if (d.veg_type === "egg") listed.push("egg");
  if (/prawn|crab/i.test(d.name)) listed.push("shellfish");
  if (/paneer|butter|rasmalai/i.test(d.name)) listed.push("dairy");
  if (/peanut/i.test(d.name)) listed.push("peanut");
  return !(r.allergens ?? []).some(
    (x) =>
      ![
        "peanut",
        "tree_nut",
        "soy",
        "dairy",
        "shellfish",
        "gluten",
        "egg",
      ].includes(normalize(x)) || listed.includes(normalize(x)),
  );
}
export function travel(r: Restaurant, p: Profile) {
  const rad = Math.PI / 180;
  const a =
    Math.sin(((r.lat - p.lat) * rad) / 2) ** 2 +
    Math.cos(p.lat * rad) *
      Math.cos(r.lat * rad) *
      Math.sin(((r.lng - p.lng) * rad) / 2) ** 2;
  return Math.ceil(
    (6371 * 2 * Math.asin(Math.sqrt(Math.min(1, a))) * 1.2 * 60) / 24,
  );
}
function restaurant(s: State, id: string) {
  const r = venues.get(id);
  ensure(r && r.city === s.profile.city, "Restaurant unavailable in your city");
  return r;
}
function menu(s: State, r: Restaurant, f: Filter) {
  const rules = merge(s.profile, merge(s.rules, f)),
    minutes = travel(r, s.profile);
  const q = f.query?.toLowerCase().trim() ?? "";
  return menus
    .get(r.id)!
    .filter(
      (d) =>
        safe(d, rules) &&
        d.price >= (f.min_price ?? 0) &&
        d.price <=
          Math.min(f.max_price ?? Infinity, rules.max_total ?? Infinity) &&
        d.spice_level >= (f.min_spice ?? 1) &&
        d.spice_level <= (f.max_spice ?? 5) &&
        d.prep_minutes + minutes <= (f.max_eta ?? Infinity) &&
        (d.name + " " + r.name + " " + r.cuisine + " " + d.id + " " + r.id)
          .toLowerCase()
          .includes(q),
    )
    .map((d) => ({ ...d, eta_minutes: d.prep_minutes + minutes }))
    .sort((a, b) => b.rating - a.rating || a.price - b.price);
}
export function getMenu(s: State, id: string) {
  const { description, ...r } = restaurant(s, id);
  return { restaurant: r, dishes: menu(s, r, {}) };
}
// A diet label on its own is a filter, not a literal restaurant or dish name.
export function search(s: State, f: Filter) {
  const term = f.query
    ?.trim()
    .toLowerCase()
    .replace(/[- ]friendly\b/, "")
    .replace(/\s+(food|meals?|options?|dishes)$/, "");
  const parsed = diet.safeParse(term === "vegetarian" ? "veg" : term);
  if (parsed.success)
    f = { ...f, query: undefined, diet: merge(f, { diet: parsed.data }).diet };
  ensure(
    !f.city || f.city === s.profile.city,
    "Change your profile city first",
  );
  return {
    restaurants: restaurants
      .filter(
        (r) =>
          r.city === s.profile.city &&
          r.is_open &&
          r.rating >= (f.min_rating ?? 0) &&
          r.cuisine.toLowerCase().includes(f.cuisine?.toLowerCase() ?? ""),
      )
      .map(({ description, ...r }) => ({
        ...r,
        dishes: menu(s, r, f).slice(0, 3),
      }))
      .filter((r) => r.dishes.length)
      .sort((a, b) => b.rating - a.rating)
      .slice(0, f.limit ?? 20),
  };
}
export function cart(s: State, validate = true) {
  const rules = merge(s.profile, s.rules);
  const items = Object.entries(s.cart).map(([id, quantity]) => {
    const d = byId.get(id);
    ensure(
      d && Number.isInteger(quantity) && quantity > 0 && quantity <= 50,
      "Choose a valid dish and quantity from 1 to 50",
    );
    const r = restaurant(s, d.restaurant_id);
    if (validate) {
      ensure(r.is_open, "Restaurant closed. Remove this item.");
      ensure(
        safe(d, rules),
        "Diet or allergen conflict. Choose a compatible dish.",
      );
    }
    return {
      ...d,
      quantity,
      restaurant_name: r.name,
      eta_minutes: travel(r, s.profile) + d.prep_minutes,
    };
  });
  const total = items.reduce((n, d) => n + d.price * d.quantity, 0);
  if (validate)
    ensure(
      total <= (rules.max_total ?? Infinity),
      "Cart exceeds request maximum. Reduce quantity.",
    );
  return {
    items,
    total,
    eta_minutes: Math.max(0, ...items.map((i) => i.eta_minutes)),
    version: s.version,
    over_budget: total > s.profile.budget,
    requires_extra: total > 2000,
    rules: s.rules,
  };
}
export function edit(
  s: State,
  id: string,
  n: number,
  add: boolean,
  rules: Rules = {},
) {
  ensure(
    byId.has(id) && Number.isInteger(n) && n >= (add ? 1 : 0) && n <= 50,
    "Invalid dish or quantity",
  );
  if (!add) ensure(s.cart[id], "Dish is not in cart");
  const decreasing = !add && n < s.cart[id];
  if (n) s.cart[id] = (add ? (s.cart[id] ?? 0) : 0) + n;
  else delete s.cart[id];
  s.rules = Object.keys(s.cart).length ? merge(s.rules, rules) : {};
  invalidate(s);
  return cart(s, !decreasing);
}
export function restrict(s: State, rules: Rules) {
  const next = merge(s.rules, rules);
  if (JSON.stringify(next) !== JSON.stringify(s.rules)) {
    s.rules = next;
    invalidate(s);
  }
}
function snapshot(s: State, c: ReturnType<typeof cart>) {
  return JSON.stringify([s.profile, c]);
}
export function preview(s: State, rules: Rules = {}) {
  restrict(s, rules);
  const c = cart(s);
  ensure(c.total, "Add a dish first");
  s.preview = {
    id: secret(),
    expires_at: Date.now() + 300000,
    snapshot: snapshot(s, c),
    challenge: false,
  };
  return {
    ...c,
    confirmation_id: s.preview.id,
    expires_at: s.preview.expires_at,
  };
}
type Order = {
  items: (Dish & {
    quantity: number;
    restaurant_name: string;
    eta_minutes: number;
  })[];
  total: number;
  eta_minutes: number;
} & {
  order_id: string;
  placed_at: number;
  cancelled: boolean;
  address: string;
  city: string;
};
export function status(o: Order) {
  const ms = Date.now() - o.placed_at;
  return {
    ...o,
    status: o.cancelled
      ? "CANCELLED"
      : ms < 15000
        ? "PLACED"
        : ms < 45000
          ? "ACCEPTED"
          : ms < 90000
            ? "PREPARING"
            : ms < 120000
              ? "OUT_FOR_DELIVERY"
              : "DELIVERED",
  };
}
export function favorites(s: State) {
  const counts = new Map<string, number>();
  for (const o of s.orders) {
    if (o.city !== s.profile.city || status(o).status !== "DELIVERED") continue;
    for (const item of o.items)
      counts.set(item.id, (counts.get(item.id) || 0) + item.quantity);
  }
  return [...counts]
    .sort((a, b) => b[1] - a[1])
    .flatMap(([id]) => {
      const d = byId.get(id);
      const limits = merge(s.profile, s.rules);
      if (
        !d ||
        !venues.get(d.restaurant_id)?.is_open ||
        !safe(d, limits) ||
        d.price > (limits.max_total ?? Infinity)
      )
        return [];
      return [{ id, name: d.name }];
    })
    .slice(0, 3);
}
export function place(s: State, id: string, budget = false, extra = false) {
  const p = s.preview;
  ensure(
    p && p.id === id && p.expires_at > Date.now(),
    "Invalid or expired confirmation. Preview again.",
  );
  const c = cart(s);
  ensure(
    snapshot(s, c) === p.snapshot && c.total > 0,
    "Cart changed. Preview again.",
  );
  ensure(
    !c.over_budget || budget,
    "Explicit approval required to exceed default budget",
  );
  if (c.requires_extra && !p.challenge) {
    p.challenge = true;
    p.id = secret();
    return {
      requires_additional_confirmation: true,
      confirmation_id: p.id,
      total: c.total,
      expires_at: p.expires_at,
    };
  }
  ensure(
    !c.requires_extra || extra,
    "A second explicit confirmation is required",
  );
  const order = {
    ...c,
    order_id: secret(),
    placed_at: Date.now(),
    cancelled: false,
    address: s.profile.address,
    city: s.profile.city,
  };
  s.orders.unshift(order);
  s.cart = {};
  s.rules = {};
  invalidate(s);
  return { order: status(order) };
}
export function track(s: State, id: string, cancel = false) {
  const o = s.orders.find((o) => o.order_id === id);
  ensure(o, "Order not found", 404);
  if (cancel) {
    ensure(
      ["PLACED", "ACCEPTED"].includes(status(o).status),
      "Cancellation ends when preparation starts",
    );
    o.cancelled = true;
  }
  return { order: status(o) };
}
