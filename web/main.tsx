import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowUp,
  Check,
  ChevronDown,
  Clock3,
  MapPin,
  Minus,
  Plus,
  Search,
  ShoppingBag,
  Sparkles,
  Star,
  UserRound,
  X,
  Utensils,
  SlidersHorizontal,
  History,
} from "lucide-react";
import "@fontsource-variable/dm-sans";
import "@fontsource-variable/fraunces";
import "./style.css";
import { Dictate, ReadAloud } from "./voice.js";
import { Genie, Plate } from "./art.js";
import type {
  Profile,
  State,
  cart,
  search,
  status,
} from "../server/commerce.js";
type Basket = ReturnType<typeof cart>;
type Venue = ReturnType<typeof search>["restaurants"][number];
type Me = {
  cart: Basket;
  profile: Profile;
  orders: ReturnType<typeof status>[];
  messages: State["messages"];
};
type Preview = Basket & {
  confirmation_id: string;
  requires_additional_confirmation?: boolean;
  expires_at: number;
};
const guest = { city: "Bengaluru", diet: "veg", allergens: [], budget: 500 };
const storage = sessionStorage;
async function api(
  path: string,
  body?: unknown,
  method = body ? "POST" : "GET",
) {
  const r = await fetch("/api/" + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + storage.token,
    },
    body: JSON.stringify(body),
  });
  if (!r.ok) {
    if (r.status === 401) storage.removeItem("token");
    throw Error(
      (await r.json().catch(() => ({}))).error ||
        "Request failed. Try again shortly.",
    );
  }
  return path === "chat" ? r : await r.json();
}
const action = (name: string, args: unknown = {}) =>
  api("commerce/" + name, args);
const labels = {
  veg: "Vegetarian",
  jain: "Jain",
  eggetarian: "Eggetarian",
  nonveg: "Non-veg",
};
function ProfileFields({ p }: { p: Profile }) {
  return (
    <>
      <label>
        City
        <select name="city" defaultValue={p.city}>
          {["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"].map(
            (c) => (
              <option key={c}>{c}</option>
            ),
          )}
        </select>
      </label>
      <label>
        Address
        <input
          name="address"
          placeholder="City centre"
          defaultValue={p.address === p.city + " centre" ? "" : p.address}
        />
      </label>
      <div className="pair">
        {["lat", "lng"].map((key, i) => (
          <label key={key}>
            {i ? "Longitude" : "Latitude"}
            <input
              type="number"
              step="any"
              name={key}
              placeholder="City centre"
              defaultValue={
                p.address === p.city + " centre" ? "" : p[key as "lat" | "lng"]
              }
            />
          </label>
        ))}
      </div>
      <div className="pair">
        <label>
          Diet
          <select name="diet" defaultValue={p.diet}>
            {Object.entries(labels).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          Budget ₹
          <input
            name="budget"
            type="number"
            min="1"
            required
            defaultValue={p.budget}
          />
        </label>
      </div>
      <label>
        Allergens, comma separated
        <input
          name="allergens"
          defaultValue={p.allergens.join(", ")}
          placeholder="peanut, dairy"
        />
      </label>
      <small>
        Catalogue labels only. Cross-contact and unlisted ingredients are
        unknown. Use synthetic details for this demo.
      </small>
    </>
  );
}
function App() {
  const [me, setMe] = useState<Me>(),
    [list, setList] = useState<Venue[]>([]),
    [modal, setModal] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [query, setQuery] = useState(""),
    [menu, setMenu] = useState<Venue>(),
    [preview, setPreview] = useState<Preview>(),
    [approved, approve] = useState(false);
  const [draft, setDraft] = useState(""),
    [trace, setTrace] = useState<string[]>([]),
    [live, setLive] = useState(""),
    [sent, setSent] = useState(""),
    [tab, setTab] = useState("chat");
  const bottom = useRef<HTMLDivElement>(null);
  const refresh = async () => {
    const m = await api("me");
    setMe(m);
    return m;
  };
  const browse = async (q = "") => {
    setQuery(q);
    setList((await action("search_restaurants", { query: q })).restaurants);
  };
  async function work(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function init() {
    if (!storage.token) {
      storage.token = (await api("eval/token", guest)).token;
      storage.account = "";
    }
    await refresh();
    await browse();
  }
  useEffect(() => {
    void work(init);
  }, []);
  useEffect(() => {
    if (sent || me?.messages.length)
      bottom.current?.scrollIntoView({ block: "nearest" });
  }, [live, trace, sent, me?.messages.length]);
  const active = me?.orders.some(
    (o) => !["CANCELLED", "DELIVERED"].includes(o.status),
  );
  useEffect(() => {
    if (!active) return;
    const abort = new AbortController();
    async function watch() {
      while (!abort.signal.aborted) {
        try {
          const response = await fetch("/api/order-events", {
            signal: abort.signal,
            headers: { Authorization: "Bearer " + storage.token },
          });
          if (!response.ok) throw Error("Tracking unavailable");
          const reader = response
            .body!.pipeThrough(new TextDecoderStream())
            .getReader();
          let buffer = "";
          while (!abort.signal.aborted) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += value;
            const events = buffer.split("\n\n");
            buffer = events.pop()!;
            for (const event of events)
              if (event.startsWith("data: ")) {
                const changes = JSON.parse(event.slice(6));
                if (abort.signal.aborted) return;
                setMe(
                  (m) =>
                    m && {
                      ...m,
                      orders: m.orders.map((o) => {
                        const next = changes.find(
                          (x: any) => x.order_id === o.order_id,
                        );
                        return next && !o.cancelled
                          ? {
                              ...o,
                              status: next.status,
                              cancelled: next.status === "CANCELLED",
                            }
                          : o;
                      }),
                    },
                );
              }
          }
        } catch {
          if (abort.signal.aborted) return;
        }
        await new Promise((resolve) => setTimeout(resolve, 3000));
        if (!abort.signal.aborted) await refresh().catch(() => {});
      }
    }
    void watch();
    return () => abort.abort();
  }, [active, me?.orders[0]?.order_id]);
  function clearPreview() {
    setPreview(undefined);
    approve(false);
  }
  function showPreview(data: Preview) {
    setPreview(data);
    approve(false);
    setTab("cart");
    setModal("");
  }
  async function chat(message: string) {
    if (!message.trim() || busy) return;
    setDraft("");
    setTrace([]);
    setSent(message);
    setLive("");
    clearPreview();
    setTab("chat");
    await work(async () => {
      try {
        const r: Response = await api("chat", { message, turn_id: crypto.randomUUID() });
        const reader = r.body!.pipeThrough(new TextDecoderStream()).getReader();
        let buffer = "";
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += value;
          const parts = buffer.split("\n\n");
          buffer = parts.pop()!;
          for (const line of parts) {
            if (!line.startsWith("data:")) continue;
            const { event, data } = JSON.parse(line.slice(5));
            if (event === "delta") setLive((v) => v + data);
            if (event === "provider")
              setTrace((v) => [...v, "Model · " + data.model]);
            if (event === "retry")
              setTrace((v) => [
                ...v,
                "Model busy · retry in " + data.seconds + "s",
              ]);
            if (event === "call")
              setTrace((v) => [
                ...v,
                data.name.replaceAll("_", " ") +
                  " " +
                  (data.args.query || data.args.dish_id || ""),
              ]);
            if (event === "result") {
              if (data.data.error) setTrace((v) => [...v, data.data.error]);
              else if (data.name === "preview_order") showPreview(data.data);
              else if (data.name === "search_restaurants") {
                setList(data.data.restaurants);
                setQuery("");
              } else if (data.data.items) {
                clearPreview();
                setMe((m) => m && { ...m, cart: data.data });
              }
            }
            if (event === "error") setError(data);
          }
        }
      } finally {
        await refresh();
        setSent("");
        setLive("");
      }
    });
  }
  function update(name: string, args: unknown = {}) {
    void work(async () => {
      const r =
        name === "place_order"
          ? await api("confirm", args)
          : await action(name, args);
      if (name === "preview_order") showPreview(r);
      else if (name === "get_menu") {
        setMenu({ ...r.restaurant, dishes: r.dishes });
        setModal("menu");
      } else if (r.requires_additional_confirmation)
        setPreview((p) => ({ ...p!, ...r }));
      else {
        clearPreview();
        setModal("");
        setTab("cart");
      }
      await refresh();
    });
  }
  function account(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fields = Object.fromEntries(new FormData(e.currentTarget)) as Record<
      string,
      string
    >;
    const {
      email,
      password,
      address,
      lat,
      lng,
      budget,
      city,
      diet,
      allergens,
    } = fields;
    const profile = {
      address: address || undefined,
      lat: lat ? +lat : undefined,
      lng: lng ? +lng : undefined,
      budget: +budget,
      city,
      diet,
      allergens: allergens
        ?.split(",")
        .map((x) => x.trim())
        .filter(Boolean),
    };
    void work(async () => {
      if (modal === "profile") await api("profile", profile, "PUT");
      else {
        storage.token = (
          await api(modal, {
            email,
            password,
            profile: modal === "signup" ? profile : undefined,
          })
        ).token;
        storage.account = "yes";
      }
      clearPreview();
      setModal("");
      setTrace([]);
      await init();
    });
  }
  if (!me)
    return (
      <div className="loading">
        <Genie size={88} />
        {error || "Setting your table…"}
        {error && <button onClick={() => location.reload()}>Retry</button>}
      </div>
    );
  const { cart, profile: p, orders } = me;
  const checkout = preview?.version === cart.version ? preview : undefined;
  const count = cart.items.reduce((n, d) => n + d.quantity, 0);
  const last = orders[0];
  function dish(d: Venue["dishes"][number]) {
    return (
      <div className="dish" key={d.id}>
        <div>
          <b>{d.name}</b>
          <small>
            ₹{d.price} · {d.eta_minutes} min · Spice {d.spice_level}/5 ·{" "}
            {d.veg_type}
          </small>
          <small>
            {d.allergens.length
              ? "Contains " + d.allergens.join(", ")
              : "No listed allergens"}
          </small>
        </div>
        <button
          disabled={busy}
          onClick={() => update("add_to_cart", { dish_id: d.id })}
        >
          Add <Plus size={15} />
        </button>
      </div>
    );
  }
  function order(o: Me["orders"][number]) {
    return (
      <section key={o.order_id} className="order">
        <b>
          {o.status.replaceAll("_", " ")} · ₹{o.total}
        </b>
        <p>{o.items.map((d) => d.quantity + " × " + d.name).join(", ")}</p>
        <small>
          {new Date(o.placed_at).toLocaleString()} · {o.city}
        </small>
        {["PLACED", "ACCEPTED"].includes(o.status) && (
          <button
            disabled={busy}
            onClick={() => update("cancel_order", { order_id: o.order_id })}
          >
            Cancel order
          </button>
        )}
      </section>
    );
  }
  return (
    <>
      <header>
        <div className="wrap bar">
          <div className="brand">
            <Genie /> Twiggy <em>Genie</em>
          </div>
          <button className="location" onClick={() => setModal("profile")}>
            <MapPin size={17} />
            {p.city}
            <ChevronDown size={15} />
          </button>
          <div className="spacer" />
          <span className="demo">Simulation only</span>
          <button
            title="Order history"
            aria-label="Order history"
            onClick={() => setModal("history")}
          >
            <History size={19} />
          </button>
          <button
            className="account"
            onClick={() => setModal(storage.account ? "profile" : "login")}
          >
            <UserRound size={17} />
            {storage.account ? "Account" : "Sign in"}
          </button>
        </div>
      </header>
      <nav>
        {["chat", "browse", "cart"].map((v) => (
          <button
            key={v}
            className={tab === v ? "active" : ""}
            onClick={() => setTab(v)}
          >
            {v === "cart"
              ? "Bag (" + count + ")"
              : v === "chat"
                ? "Ask Genie"
                : "Explore"}
          </button>
        ))}
      </nav>
      {error && (
        <button role="alert" onClick={() => setError("")}>
          {error}
          <X size={16} />
        </button>
      )}
      <main className="wrap" data-tab={tab}>
        <section className="chat panel">
          <div className="row title">
            <Genie size={38} />
            <h2>Ask Genie</h2>
            <ReadAloud
              text={
                me.messages.findLast((m) => m.role === "assistant")?.content ??
                ""
              }
            />
            <div className="spacer" />
            <button
              aria-label="Edit preferences"
              title="Edit preferences"
              onClick={() => setModal("profile")}
            >
              <SlidersHorizontal size={17} />
            </button>
          </div>
          <button className="prefs" onClick={() => setModal("profile")}>
            {labels[p.diet]} · ₹{p.budget} budget{" "}
            {p.allergens.length ? " · Avoid " + p.allergens.join(", ") : ""}
          </button>
          <div className="conversation" aria-live="polite">
            {!me.messages.length && !sent && (
              <div className="intro">
                <Genie size={94} />
                <h1>
                  What are you
                  <br /> craving<em> today?</em>
                </h1>
                <p>
                  Tell me what sounds good. I’ll find a match and build your
                  bag.
                </p>
                {[
                  "Something spicy under ₹300",
                  "Find me a light lunch",
                  "Dessert in 30 minutes",
                ].map((q) => (
                  <button key={q} disabled={busy} onClick={() => chat(q)}>
                    <Sparkles size={14} />
                    {q}
                  </button>
                ))}
              </div>
            )}
            {me.messages.map((m, i) => (
              <React.Fragment key={i}>
                {i === me.messages.length - 1 &&
                  !sent &&
                  m.role === "assistant" &&
                  trace.length > 0 && <Trace rows={trace} />}
                <div className={m.role}>{m.content}</div>
              </React.Fragment>
            ))}
            {sent && (
              <>
                <div className="user">{sent}</div>
                <Trace rows={trace} />
                <div className="assistant">{live || "Thinking…"}</div>
              </>
            )}
            {last && (
              <p className="progress" role="status">
                <Check size={16} /> Last order ·{" "}
                {last.status.toLowerCase().replaceAll("_", " ")}
              </p>
            )}
            <div ref={bottom} />
          </div>
          <form
            className="composer"
            onSubmit={(e) => {
              e.preventDefault();
              void chat(draft);
            }}
          >
            <input
              required
              maxLength={900}
              aria-label="Ask Genie"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Ask for a dish or edit…"
            />
            <Dictate disabled={busy} onText={setDraft} onError={setError} />
            <button aria-label="Send" disabled={busy || !draft.trim()}>
              <ArrowUp />
            </button>
          </form>
        </section>
        <section className="explore">
          <div className="row">
            <h2>Explore nearby</h2>
            <div className="spacer" />
            <button onClick={() => work(() => browse())}>See all</button>
          </div>
          <form
            className="search"
            onSubmit={(e) => {
              e.preventDefault();
              void work(() => browse(query));
            }}
          >
            <Search size={18} />
            <input
              aria-label="Search food"
              placeholder="Dish, restaurant or cuisine"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button>Search</button>
          </form>
          <div className="cards">
            {!list.length && (
              <p>No matches. Try another dish or review your preferences.</p>
            )}
            {list.map((v) => {
              const d = v.dishes[0];
              return (
                <article key={v.id}>
                  <button
                    className="picture"
                    onClick={() => update("get_menu", { restaurant_id: v.id })}
                  >
                    <Plate name={d.name} />
                    <span>
                      <Star size={12} fill="currentColor" />
                      {v.rating}
                    </span>
                  </button>
                  <div className="info">
                    <button
                      className="venue"
                      onClick={() =>
                        update("get_menu", { restaurant_id: v.id })
                      }
                    >
                      {v.name}
                    </button>
                    <small>
                      {v.cuisine} · <Clock3 size={12} /> {d.eta_minutes} min
                    </small>
                    <div className="pick">{d.name}</div>
                    <div className="row">
                      <b>₹{d.price}</b>
                      <div className="spacer" />
                      <button
                        className="add"
                        disabled={busy}
                        onClick={() => update("add_to_cart", { dish_id: d.id })}
                      >
                        Add <Plus size={14} />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
        <aside className="panel">
          <div className="row title">
            <ShoppingBag size={22} />
            <h2>Your bag</h2>
            <div className="spacer" />
            <span className="count">{count}</span>
          </div>
          {!count && !last && (
            <div className="empty">
              <div>
                <Utensils size={35} />
              </div>
              <h3>Room for something good</h3>
              <p>Ask Genie or add a dish from a nearby kitchen.</p>
            </div>
          )}
          {cart.items.map((d) => (
            <div className="line" key={d.id}>
              <b>{d.name}</b>
              <small>{d.restaurant_name}</small>
              <div className="row">
                <button
                  disabled={busy}
                  aria-label={"Decrease " + d.name}
                  onClick={() =>
                    update("set_quantity", {
                      dish_id: d.id,
                      quantity: d.quantity - 1,
                    })
                  }
                >
                  <Minus size={14} />
                </button>
                {d.quantity}
                <button
                  disabled={busy}
                  aria-label={"Increase " + d.name}
                  onClick={() =>
                    update("set_quantity", {
                      dish_id: d.id,
                      quantity: d.quantity + 1,
                    })
                  }
                >
                  <Plus size={14} />
                </button>
                <div className="spacer" />₹{d.quantity * d.price}
              </div>
            </div>
          ))}
          {!!count && (
            <>
              <div className="row total">
                <b>Total</b>
                <div className="spacer" />₹{cart.total}
              </div>
              <small>
                {cart.eta_minutes} min · {p.address}
              </small>
              {checkout ? (
                <div className="review">
                  <b>
                    {checkout.requires_additional_confirmation
                      ? "Confirm again above ₹2,000"
                      : "Review your order"}
                  </b>
                  <p>
                    ₹{checkout.total} · {count} items · {checkout.eta_minutes}{" "}
                    min
                  </p>
                  {checkout.over_budget && (
                    <label>
                      <input
                        type="checkbox"
                        checked={approved}
                        onChange={(e) => approve(e.target.checked)}
                      />{" "}
                      I approve exceeding my ₹{p.budget} budget.
                    </label>
                  )}
                  <button
                    className="primary"
                    disabled={busy || (checkout.over_budget && !approved)}
                    onClick={() =>
                      update("place_order", {
                        confirmation_id: checkout.confirmation_id,
                        approve_over_budget: approved,
                        additional_confirmation:
                          !!checkout.requires_additional_confirmation,
                      })
                    }
                  >
                    {checkout.requires_additional_confirmation
                      ? "Confirm again"
                      : checkout.requires_extra
                        ? "Confirm step 1 of 2"
                        : "Confirm order"}{" "}
                    · ₹{checkout.total}
                  </button>
                  <button onClick={clearPreview}>Back to bag</button>
                </div>
              ) : (
                <button
                  disabled={busy}
                  className="primary"
                  onClick={() => update("preview_order")}
                >
                  Preview order
                </button>
              )}
            </>
          )}
          {last && order(last)}
          <div className="notice">
            <MapPin size={17} />
            <div>
              <b>{p.address}</b>
              <small>Simulated delivery · No payment</small>
            </div>
          </div>
          <small>
            Diet filters use catalogue data. Check menu labels. Cross-contact is
            unknown.
          </small>
        </aside>
      </main>
      {modal && (
        <div className="overlay" onClick={() => setModal("")}>
          <section
            role="dialog"
            aria-modal="true"
            className="panel modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="row">
              <h2>
                {
                  (
                    {
                      profile: "Your preferences",
                      login: "Welcome back",
                      signup: "Create account",
                      menu: menu?.name,
                      history: "Order history",
                    } as Record<string, string>
                  )[modal]
                }
              </h2>
              <div className="spacer" />
              <button aria-label="Close" onClick={() => setModal("")}>
                <X />
              </button>
            </div>
            {modal === "history" ? (
              orders.length ? (
                orders.map(order)
              ) : (
                <p>No orders yet.</p>
              )
            ) : modal === "menu" ? (
              menu?.dishes.map(dish)
            ) : (
              <form key={modal} onSubmit={account}>
                {modal !== "profile" && (
                  <>
                    <label>
                      Email
                      <input
                        name="email"
                        required
                        type="email"
                        autoComplete="email"
                      />
                    </label>
                    <label>
                      Password
                      <input
                        required
                        type="password"
                        name="password"
                        autoComplete={
                          modal === "login"
                            ? "current-password"
                            : "new-password"
                        }
                        minLength={10}
                        placeholder="10 characters minimum"
                      />
                    </label>
                    <small>Signing in starts a separate bag and chat.</small>
                  </>
                )}
                {modal !== "login" && <ProfileFields p={p} />}
                <button className="primary" disabled={busy}>
                  {modal === "profile"
                    ? "Save & reset bag and chat"
                    : modal === "login"
                      ? "Sign in"
                      : "Create account"}
                </button>
                {modal !== "profile" ? (
                  <button
                    type="button"
                    onClick={() =>
                      setModal(modal === "login" ? "signup" : "login")
                    }
                  >
                    {modal === "login" ? "Create account" : "Sign in instead"}
                  </button>
                ) : (
                  storage.account && (
                    <button
                      type="button"
                      onClick={() =>
                        work(async () => {
                          await api("logout", {});
                          storage.clear();
                          location.reload();
                        })
                      }
                    >
                      Sign out
                    </button>
                  )
                )}
              </form>
            )}
          </section>
        </div>
      )}
    </>
  );
}
function Trace({ rows }: { rows: string[] }) {
  return (
    <div className="trace">
      {rows.map((v, i) => (
        <div key={i}>
          <Sparkles size={13} /> {v}
        </div>
      ))}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
