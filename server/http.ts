import { receipt } from "./receipts.js";
import { setTimeout as pause } from "node:timers/promises";
import express, {
  type Request,
  type Response,
  type NextFunction,
} from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";
import { z } from "zod";
import {
  cart,
  ensure,
  profileSchema,
  invalidate,
  status,
  Problem,
  search,
  filterSchema,
  getMenu,
  edit,
  restrictions,
  track,
  preview,
  place,
} from "./commerce.js";
import { create, login, transact, logout } from "./store.js";
export const app = express();
if (process.env.VERCEL) app.set("trust proxy", 1);
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        "upgrade-insecure-requests": process.env.VERCEL ? [] : null,
      },
    },
  }),
  express.json({ limit: "64kb" }),
);
app.use((_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
const credentials = z.strictObject({
  email: z.email().max(254).toLowerCase(),
  password: z.string().min(10).max(128),
});
const authLimit = rateLimit({ windowMs: 60000, limit: 20 });
app.post(
  "/api/eval/token",
  rateLimit({ windowMs: 60000, limit: 100 }),
  async (req, res) => {
    res.json(await create(profileSchema.parse(req.body)));
  },
);
app.post("/api/signup", authLimit, async (req, res) => {
  const { profile, email, password } = credentials
    .extend({ profile: profileSchema })
    .parse(req.body);
  res.json(await create(profile, email, password));
});
app.post("/api/login", authLimit, async (req, res) => {
  const { email, password } = credentials.parse(req.body);
  res.json(await login(email, password));
});
export function bearer(req: Request) {
  return (
    /^Bearer ([\w-]{43})$/i.exec(req.get("authorization") ?? "")?.[1] ?? ""
  );
}
app.post("/api/logout", async (req, res) => {
  await logout(bearer(req));
  res.json({ ok: true });
});
export const dishId = z.string().regex(/^D\d{4}$/),
  restaurantId = z.string().regex(/^R\d{3}$/),
  qty = z.int().min(1).max(50),
  opaque = z.string().regex(/^[\w-]{43}$/);
export const inputs = {
  search_restaurants: filterSchema,
  get_menu: z.strictObject({ restaurant_id: restaurantId }),
  add_to_cart: z.strictObject({
    dish_id: dishId,
    quantity: qty.default(1),
    ...restrictions,
  }),
  swap_item: z.strictObject({
    dish_id: dishId,
    replacement_id: dishId,
    ...restrictions,
  }),
  set_quantity: z.strictObject({
    dish_id: dishId,
    quantity: z.int().min(0).max(50),
  }),
  view_cart: z.strictObject({}),
  preview_order: z.strictObject(restrictions),
  place_order: z.strictObject({
    operation_id: z
      .string()
      .regex(/^[A-Za-z0-9_-]{16,96}$/)
      .optional(),
    confirmation_id: opaque,
    approve_over_budget: z.boolean().optional(),
    additional_confirmation: z.boolean().optional(),
  }),
  track_order: z.strictObject({ order_id: opaque }),
  cancel_order: z.strictObject({ order_id: opaque }),
};
export type Action = keyof typeof inputs;
export function execute(
  token: string,
  name: Action,
  raw: unknown,
  mutation?: unknown,
) {
  ensure(Object.hasOwn(inputs, name), "Unknown operation");
  const checkout =
    name === "place_order" ? inputs.place_order.parse(raw) : undefined;
  const id =
    checkout?.operation_id ??
    (mutation !== undefined &&
    ["add_to_cart", "set_quantity", "swap_item"].includes(name)
      ? z
          .string()
          .regex(/^[a-f0-9]{64}$/)
          .parse(mutation)
      : undefined);
  const op = id
    ? receipt(id, name, checkout ?? inputs[name].parse(raw))
    : undefined;
  return transact<unknown>(
    token,
    (s) => {
      switch (name) {
        case "search_restaurants":
          return search(s, inputs[name].parse(raw));
        case "get_menu":
          return getMenu(s, inputs[name].parse(raw).restaurant_id);
        case "view_cart":
          inputs[name].parse(raw);
          return cart(s, false);
        case "add_to_cart": {
          const a = inputs[name].parse(raw);
          return edit(s, a.dish_id, a.quantity, true, a);
        }
        case "swap_item": {
          const a = inputs[name].parse(raw);
          const n = s.cart[a.dish_id];
          ensure(
            n && a.dish_id !== a.replacement_id,
            "Choose a current dish and a different replacement",
          );
          delete s.cart[a.dish_id];
          return edit(s, a.replacement_id, n, true, a);
        }
        case "set_quantity": {
          const a = inputs[name].parse(raw);
          return edit(s, a.dish_id, a.quantity, false);
        }
        case "preview_order":
          return preview(s, inputs[name].parse(raw));
        case "place_order": {
          const a = checkout!;
          return place(
            s,
            a.confirmation_id,
            a.approve_over_budget,
            a.additional_confirmation,
          );
        }
        case "track_order":
        case "cancel_order":
          return track(
            s,
            inputs[name].parse(raw).order_id,
            name === "cancel_order",
          );
      }
    },
    !["get_menu", "search_restaurants", "view_cart", "track_order"].includes(
      name,
    ),
    op,
  );
}
app.post("/api/commerce/:name", async (req, res) => {
  res.json(await execute(bearer(req), req.params.name as Action, req.body));
});
app.get("/api/me", async (req, res) => {
  res.json(
    await transact(
      bearer(req),
      (s) => ({
        profile: s.profile,
        cart: cart(s, false),
        orders: s.orders.map(status),
        messages: s.messages,
      }),
      false,
    ),
  );
});
app.get("/api/order-events", async (req, res) => {
  const token = bearer(req);
  const until = Date.now() + 52000;
  let previous = "";
  while (!res.destroyed && Date.now() < until) {
    const orders = await transact(
      token,
      (s) =>
        s.orders
          .filter((o) => Date.now() - o.placed_at < 180000)
          .map((o) => ({ order_id: o.order_id, status: status(o).status })),
      false,
    );
    if (res.destroyed) break;
    if (!res.headersSent) {
      res.set({
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        "X-Accel-Buffering": "no",
      });
      res.flushHeaders();
    }
    const data = JSON.stringify(orders);
    if (previous !== data) {
      res.write("data: " + data + "\n\n");
      previous = data;
    } else res.write(": ping\n\n");
    if (!orders.some((o) => !["CANCELLED", "DELIVERED"].includes(o.status)))
      break;
    await pause(3000);
  }
  res.end();
});
app.put("/api/profile", async (req, res) => {
  const p = profileSchema.parse(req.body);
  res.json(
    await transact(bearer(req), (s) => {
      ensure(
        s.busyUntil < Date.now(),
        "Wait for the conversation turn to finish",
        409,
      );
      s.profile = p;
      s.cart = {};
      s.rules = {};
      s.messages = [];
      invalidate(s);
      return p;
    }),
  );
});
export function errorHandler(
  e: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
) {
  if (res.headersSent) {
    res.end();
    return;
  }
  const code =
    e instanceof Problem
      ? e.status
      : e instanceof z.ZodError || e instanceof SyntaxError
        ? 400
        : 500;
  if (code === 401) res.set("WWW-Authenticate", "Bearer");
  if (code === 500)
    console.error("Request failed", e instanceof Error ? e.name : "unknown");
  res.status(code).json({
    error:
      e instanceof Problem
        ? e.message
        : e instanceof z.ZodError
          ? e.issues.map((i) => i.path.join(".") + " " + i.message).join(", ")
          : code === 400
            ? "Invalid JSON"
            : "Service unavailable",
  });
}
