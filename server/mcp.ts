import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { z } from "zod";
import { app, bearer, inputs, execute, type Action } from "./http.js";
import { transact } from "./store.js";
import { Problem, ensure } from "./commerce.js";
const number = z.number(),
  str = z.string(),
  bool = z.boolean();
const dish = z.object({
  id: str,
  restaurant_id: str,
  name: str,
  price: number,
  rating: number,
  spice_level: number,
  prep_minutes: number,
  eta_minutes: number,
  veg_type: z.enum(["veg", "egg", "nonveg"]),
  jain_friendly: bool,
  allergens: z.array(str),
});
const restaurant = z.object({
  id: str,
  city: str,
  name: str,
  cuisine: str,
  lat: number,
  lng: number,
  rating: number,
  open_hours: str,
  is_open: bool,
  price_band: number,
});
const basket = z.object({
  items: z.array(dish.extend({ quantity: number, restaurant_name: str })),
  total: number,
  eta_minutes: number,
  version: number,
  over_budget: bool,
  requires_extra: bool,
  rules: inputs.preview_order,
});
const confirm = { confirmation_id: str, expires_at: number };
const order = basket.extend({
  order_id: str,
  placed_at: number,
  cancelled: bool,
  status: z.enum([
    "PLACED",
    "ACCEPTED",
    "PREPARING",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
    "CANCELLED",
  ]),
  address: str,
  city: str,
});
const ordered = z.object({ order });
const outputs = {
  search_restaurants: z.object({
    restaurants: z.array(restaurant.extend({ dishes: z.array(dish) })),
  }),
  get_menu: z.object({ restaurant, dishes: z.array(dish) }),
  add_to_cart: basket,
  view_cart: basket,
  swap_item: basket,
  set_quantity: basket,
  preview_order: basket.extend(confirm),
  place_order: z.object({
    order: order.optional(),
    requires_additional_confirmation: z.literal(true).optional(),
    confirmation_id: str.optional(),
    expires_at: number.optional(),
    total: number.optional(),
  }),
  track_order: ordered,
  cancel_order: ordered,
};
const descriptions: Record<Action, string> = {
  search_restaurants:
    "Open local restaurants with compatible dishes. query is a literal substring of dish, cuisine, ID or restaurant. Omit for any. min_rating is restaurant rating. Spice 1-5. ETA minutes. Pass request restrictions also on add.",
  get_menu: "Full compatible menu for one restaurant ID. Check is_open.",
  add_to_cart:
    "Add quantity of a dish by dish_id. Include any stricter diet, allergens or max_total in INR. These persist for this cart.",
  swap_item:
    "Replace a cart line atomically, preserving quantity and all restrictions.",
  set_quantity: "Set absolute quantity of an existing line. Zero removes it.",
  view_cart: "Read current items, quantities, rupee total, ETA and limits.",
  preview_order:
    "Validate cart, display full preview and ask for confirmation. ID valid 5 minutes. Never order without explicit consent.",
  place_order:
    "Only after explicit consent to this preview. approve_over_budget needs specific consent. Above INR 2000 ask again using returned replacement ID and additional_confirmation=true.",
  track_order: "Read status of one of your simulated orders.",
  cancel_order: "Cancel a simulated order before PREPARING.",
};
export function registerMcp() {
  app.all("/mcp", async (req, res) => {
    const token = bearer(req);
    await transact(token, () => true, false);
    if (req.headers.origin)
      ensure(
        URL.canParse(req.headers.origin) &&
          new URL(req.headers.origin).host === req.get("host"),
        "Origin denied",
        403,
      );
    if (req.method !== "POST") {
      res.set("Allow", "POST").sendStatus(405);
      return;
    }
    const server = new McpServer({ name: "twiggy-genie", version: "1.0.0" });
    for (const name of Object.keys(inputs) as Action[]) {
      const outputSchema: z.ZodObject = outputs[name];
      const inputSchema: z.ZodObject = inputs[name];
      server.registerTool(
        name,
        { description: descriptions[name], inputSchema, outputSchema },
        async (args, extra) => {
          try {
            const structuredContent = outputSchema.parse(
              await execute(token, name, args, extra._meta?.["twiggy/operation"]),
            );
            return {
              structuredContent,
              content: [
                {
                  type: "text" as const,
                  text: JSON.stringify(structuredContent),
                },
              ],
            };
          } catch (e) {
            return {
              isError: true,
              content: [
                {
                  type: "text" as const,
                  text:
                    e instanceof Problem
                      ? e.message
                      : "Cannot complete request. Check arguments and retry.",
                },
              ],
            };
          }
        },
      );
    }
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.on("close", () => {
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });
}
export async function connect(base: string, token: string, signal?: AbortSignal) {
  const client = new Client({ name: "genie", version: "1.0.0" });
  try {
    await client.connect(
      new StreamableHTTPClientTransport(new URL("/mcp", base), {
        requestInit: { headers: { Authorization: "Bearer " + token } },
      }),
      { signal, timeout: 12000 },
    );
    return client;
  } catch (error) {
    await client.close().catch(() => {});
    throw error;
  }
}
