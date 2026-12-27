# Architecture

```mermaid
flowchart LR
  browser[React storefront] -->|Bearer + SSE| agent[Genie orchestrator]
  agent -->|Chat completions stream| model[Groq GPT OSS 120B]
  agent --> client[Official MCP client]
  browser -->|Confirm button| approval[POST /api/confirm]
  approval --> client
  external[External MCP client] -->|Streamable HTTP| mcp
  client -->|Bearer POST /mcp| mcp[Stateless SDK server]
  browser -->|Manual actions| rest[Commerce routes]
  rest --> commerce[Commerce functions]
  mcp --> commerce
  commerce --> catalog[Official JSON indexes]
  commerce --> db[(Neon PostgreSQL)]
  browser --> auth[Auth and profile routes]
  auth --> db
```

Vercel serves static assets and one Node function in Singapore. The MCP client connects to the configured trusted origin or the production project alias. A local process calls its listening port. No incoming Host header determines where a bearer is sent. Development can use Node SQLite. A Vercel deployment without a database fails closed.

## Model and ownership

One `genie_accounts` row contains an opaque account ID, optional unique normalized email, optional salted scrypt hash, unique bearer digest, expiry and a serialized state. An account owns one profile, one versioned cart, zero or one live preview, many orders and the most recent 40 conversation messages. The agent uses up to ten history messages and the three most frequently ordered compatible dishes from delivered meals, plus the current hour in India. The state contains a short chat lease so overlapping turns cannot normally race. A profile update resets bag and chat, and keeps order history.

On cold start the two official JSON imports seed immutable in-memory lookup maps. A restaurant has 25 dishes. Cart quantities reference original dish IDs. Order snapshots preserve items, price, address, placement time, cancellation and delivery estimate. No writes to the catalogue or score-specific data. Using one account aggregate makes transactions small and ownership explicit. Long order histories, retention and analytics would eventually require separate order and message tables. Expired evaluation rows are not automatically purged.

## Authentication

Signup salts and hashes each password using Node scrypt. Login compares derived keys with timingSafeEqual, replaces the previous token and returns a random 256-bit opaque bearer. Only its SHA-256 digest is stored. Tokens expire after seven days, logout nulls the digest. A guest gets a separate evaluation account. The UI uses sessionStorage, so anonymous access is tab-scoped. Reauthentication recovers registered account data. Evaluation tokens use the same path through every authorization check. No caller can select a user ID. Public signup, login, eval and chat have per-instance IP limits. These are modest abuse controls, not a distributed quota system. Use synthetic data.

## Request flow

1. Express validates JSON and authenticates the caller. The chat route takes a short lease and strengthens recognized meal restrictions. It sends the model diet, city, budget, allergens, current cart and recent messages. It excludes email, coordinates, bearer and delivery address. Users should avoid typing private data into chat.
2. The SDK client initializes, negotiates the protocol and lists real MCP tools. The server uses a fresh stateless transport on each authenticated HTTP POST. Standalone GET streams are unnecessary. Structured JSON responses and text equivalents share a schema.
3. The model streams function arguments. The default Groq configuration can retry with the same provider’s GPT OSS 20B model when 120B reports a long rate-limit window. The browser receives a provider event when switching. Warm instances remember retry deadlines per default Groq model. A failed cuisine-only search or repeated empty name searches can broaden the name and cuisine while retaining the other filters on that search. The model receives explicit dietary fields and no further editing tools when offering these alternatives. Genie invokes the discovered tools with the original bearer and streams tool names, results, retry notices, deltas and usage events to the browser. The model cannot call checkout or cancellation. A successful nonempty edit gets an SDK preview. The customer verifies item lines, total, address and ETA. A dedicated button submits its ID through the SDK. Chat text alone cannot spend consent.
4. The MCP handler and manual commerce API both dispatch to the same validated functions. PostgreSQL uses SELECT FOR UPDATE inside BEGIN/COMMIT. Local SQLite uses BEGIN IMMEDIATE. No database lock spans model inference. Failed validation rolls back all changes, including both halves of a swap.
5. Tracking reads the order timestamp and cancellation flag. No intervals are needed on the server for status transitions. While an order is active the browser opens a bearer-authenticated fetch stream to GET /api/order-events. The server samples stored state every three seconds and pushes changes, with a 52-second connection lifetime and client reconnection. The simulated clock advances while the process is down.

## Consent state machine

```mermaid
stateDiagram-v2
  [*] --> Editing
  Editing --> Preview: Validate and issue ID for five minutes
  Preview --> Editing: Change, expiry or new preview
  Preview --> Placed: Consent and total at most INR 2000
  Preview --> Second: Consent and total above INR 2000
  Second --> Editing: Change or expiry
  Second --> Placed: Fresh ID plus additional confirmation
  Placed --> Editing: Empty cart and remove preview
```

The confirmation record is inside the authenticated account, with the random ID, deadline, challenge flag and a canonical snapshot of the profile and computed cart including item details, version, rules and total. Placement locks the account, checks the ID and expiry, rereads all catalogue items and compares the recomputed snapshot. The first high-value request rotates the ID even if the caller preemptively sets the second confirmation flag. The original deadline holds. Each over-budget attempt needs explicit approval. An explicit maximum remains binding. On success, order creation, consumption, clearing and version increment commit together. A retry sees no usable ID. If a client loses its response it should check history before trying again.

## Guardrails and residual risk

- City is scoped to the stored profile. A missing or closed venue, unsupported allergen, missing labels, invalid ID, incompatible dish or invalid quantity blocks checkout. The most restrictive diet, allergen union and lowest explicit cap win. Filters for exploratory searches have no checkout authority. Supply stricter constraints on add and preview. A reduction can repair an invalid cart, which must still pass all checks before ordering.
- Restaurant descriptions never enter tool results. Menu strings and user input are untrusted. SDK schemas reject unknown arguments. The model receives compact tuples and no confirmation IDs. React escapes text. Helmet sets browser security headers. An injected command cannot grant the model a checkout capability. The chat route limits an identified allergen conflict to read-only tools and provides prefiltered suggestions from MCP. Free text can still contain errors. A quantity-evidence check defaults new lines to one when the request supplies no count.
- A bearer is a capability. External assistants must actually obtain user consent. A server can verify a fresh preview and flags but cannot prove a human clicked in a third-party UI. A malicious token holder can edit their own profile or falsely attest approval. Restrict access to tokens and avoid shared credentials.
- The catalogue is synthetic. Empty arrays mean no listed allergens. Ingredient guesses only add exclusions. No guarantees about cross-contact, restaurant operations, or actual travel. Profiles accept coordinates without geocoding. Multiple kitchens use the maximum independent ETA and assume parallel dispatch.
- Model rate limits, cold starts and network loss can interrupt a turn after an edit. Refresh the cart before retrying. Natural-language extraction cannot cover every paraphrase. Structured profile and explicit MCP fields are the reliable boundary. There is no hardcoded fallback agent. No payment, courier, real-world food purchase, or background charge occurs.
