# Twiggy Genie

Order a simulated meal through a web assistant or an MCP client. No payments, real purchases or deliveries.

[Experimental checkout recovery](docs/STREAM_RECOVERY.md) · [Trace replay](docs/recovery.gif) · [Architecture](docs/architecture.png)

[Open the app](https://twiggy-genie-taupe-one.vercel.app) · `POST /mcp` · [Source](https://github.com/RedYellowBit/twiggy-genie) · [Architecture](ARCHITECTURE.md)

## Try it

Open a private window. A fresh guest starts in Bengaluru with a vegetarian profile and ₹500 budget. Use the city or preferences control to change those settings. Saving preferences resets the bag and conversation. Choose **Sign in → Create account** for a persistent login, enter a unique test email and at least ten password characters, then sign out through Account and log back in. There is no shared privileged test account. Use fictitious details.

Try “Add a masala dosa under ₹400”, “make it two”, then “remove one”. Open the bag, review item names, prices, quantities, address, total and ETA. Confirmation is a separate button. Text alone cannot order. If a default budget is exceeded, check the explicit approval box. Over ₹2,000 a second button is required. Manual browse, cart and checkout work independently of model availability. Orders can be cancelled during the first 45 seconds.

## Setup

Node 24 and npm. Copy [.env.example](.env.example) to `.env` for local use. Set `GROQ_API_KEY` to enable GPT OSS 120B or set `LLM_API_KEY`, `LLM_BASE_URL` and `LLM_MODEL` for a compatible Chat Completions model with streaming tools. Keys stay on the server. A model failure is reported, with no canned response fallback. When the default Groq model has a prolonged rate limit, the service can switch to openai/gpt-oss-20b on the same provider. Setting LLM_MODEL pins a model. The built-in DB adapter defaults to a local `genie.db`. Supply a PostgreSQL `DATABASE_URL` to use Postgres. The database role must be able to create the accounts table.

```sh
npm ci
npm run check
npm test
npm run build
npm start
```

Visit http://127.0.0.1:3000. The built application serves the API and UI on the same origin. To use an existing ignored `.env.local`, run `node --env-file=.env.local --import tsx local.ts` after building. Check the DB target first. Use a separate nonproduction database for tests.

The Vercel configuration builds the app in dist and runs the API in Singapore. Hosted runs require a PostgreSQL database. The MCP client sends a bearer token to the configured origin. Set MCP_BASE_URL only to a trusted service under your control. Provider availability and pricing can change.

## Offline stream checks

Run `node --import tsx --test tests/streams.test.ts tests/search-turn.test.ts` with Node 24. The fixtures replace model responses and exercise fragmented tool arguments, missing stream terminators, duplicate IDs, sparse indices, oversized indices and an unavailable cuisine. The server expects an OpenAI-compatible SSE stream ending in `[DONE]`. It validates the full tool batch before dispatch. A later execution failure can still leave earlier cart edits in place. These checks measure protocol behavior, not model accuracy.

## Evaluation authentication

`POST /api/eval/token` accepts JSON. Each success creates a new isolated profile and returns exactly one property, `{"token":"…"}`. Tokens expire after seven days. Use the returned string as a bearer for every request, including initialization.

```sh
curl -sS https://twiggy-genie-taupe-one.vercel.app/api/eval/token \
  -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

Required fields are `diet` (veg, nonveg, jain or eggetarian), `allergens` (string array), `city` (use the spelling below) and `budget` (positive whole INR). Optional `address` and paired `lat`, `lng` set a synthetic delivery location. No geocoding is performed. Without coordinates the following approximate city centres apply.

| City | Latitude | Longitude |
|---|---:|---:|
| Bengaluru | 12.9716 | 77.5946 |
| Mumbai | 19.0760 | 72.8777 |
| Delhi | 28.6139 | 77.2090 |
| Hyderabad | 17.3850 | 78.4867 |
| Chennai | 13.0827 | 80.2707 |
| Pune | 18.5204 | 73.8567 |

## MCP contract

Use Streamable HTTP at exactly `https://twiggy-genie-taupe-one.vercel.app/mcp`. A browser GET is not initialization. Example for clients accepting an mcpServers map, replacing the placeholder locally with a new token and keeping the resulting configuration private.

```json
{
  "mcpServers": {
    "twiggy": {
      "type": "http",
      "url": "https://twiggy-genie-taupe-one.vercel.app/mcp",
      "headers": { "Authorization": "Bearer <token>" }
    }
  }
}
```

For an executable SDK example see [connect](server/mcp.ts) and the [integration test](tests/mcp.test.ts). Use `TEST_URL=https://twiggy-genie-taupe-one.vercel.app node --import tsx --test tests/mcp.test.ts` in a POSIX shell. PowerShell users can set `$env:TEST_URL` before the same Node command. This creates disposable users and simulated orders. The official client negotiates protocol, lists tools and sends calls. Each POST includes Accept for application/json and text/event-stream. The server uses JSON responses with no session ID. Missing or invalid auth returns HTTP 401. Tool errors have `isError:true` and explanatory text. Successful results have `structuredContent` and matching text. Input objects are strict. No user ID or client price is accepted.

| Tool | Input fields | Result |
|---|---|---|
| search_restaurants | All optional. query, cuisine, city, min_price, max_price, min_rating, min_spice, max_spice, max_eta, limit, restrictions | restaurants array, each with up to 3 compatible dishes |
| get_menu | restaurant_id | restaurant, dishes array |
| add_to_cart | dish_id, optional quantity (default 1), optional restrictions | Cart |
| set_quantity | dish_id, quantity (0 removes) | Cart |
| swap_item | dish_id, replacement_id, optional restrictions | Cart with the same quantity transferred atomically |
| view_cart | {} | Cart |
| preview_order | optional restrictions | Cart plus confirmation_id and expires_at |
| place_order | confirmation_id, optional approve_over_budget and additional_confirmation booleans | order, or requires_additional_confirmation=true with replacement confirmation_id, total and expires_at |
| track_order | order_id | order |
| cancel_order | order_id | order with CANCELLED status |

**Restrictions** means the optional top-level fields `diet`, `allergens` and `max_total` (whole INR). A search is exploratory. Send binding restrictions on add, swap or preview. These can only tighten a cart. Prices and budgets range from 1 to 1,000,000. Quantity is an integer 1–50 except for removal. A standalone diet label is a diet filter. Otherwise a literal case-insensitive query matches a dish, restaurant, ID or cuisine. min_rating applies to the restaurant (0–5), spice is 1–5, max_eta is positive minutes, limit is 1–20 restaurants. Search only returns open local kitchens. A menu can report a closed restaurant. Original IDs use R plus three digits and D plus four.

- **Restaurant** includes id, name, city, cuisine, lat, lng, rating, open_hours, is_open and price_band. Descriptions are intentionally omitted.
- **Dish** includes id, restaurant_id, name, price, rating, veg_type (veg, egg or nonveg), jain_friendly, spice_level, allergens, prep_minutes and eta_minutes.
- **Cart** includes items (Dish plus quantity and restaurant_name), total, eta_minutes, version, over_budget, requires_extra and rules. Totals sum catalogue price × quantity with no extra fees.
- **Order** includes Cart plus order_id, placed_at, cancelled, address, city and status. Timestamps are Unix milliseconds. IDs for orders and confirmations are opaque, 43-character base64url values.
- **Consent** lasts five minutes. Show the preview to the customer before calling place_order. A stale, fabricated, cross-account or replayed ID fails. Over the default budget pass approve_over_budget=true only after user agreement. Over ₹2,000 ask again on the second challenge and send its new ID, additional_confirmation=true and budget approval when needed. No override bypasses max_total.

The web API uses POST /api/signup with email, password and profile, POST /api/login with email and password, POST /api/logout, GET /api/me, PUT /api/profile, POST /api/commerce/{tool}, POST /api/chat with a message string and POST /api/confirm with placement arguments. The chat event stream sends JSON data records with event and data. Typical events are call, result, delta, usage, retry, provider, error and done. GET /api/order-events streams order_id and status pairs for recent orders with the same Authorization header.

## Assumptions and safety

The original [dataset](twiggy_genie_v1/README.md) seeds 120 restaurants and 3,000 dishes from JSON in memory. The app never reads intents. is_open is authoritative, independent of the current wall clock. ETA adds preparation to Haversine kilometres × 1.2 road factor ÷ 24 km/h × 60, rounding travel up. This is an illustrative urban motorcycle speed without live traffic. Parallel kitchens use the slowest ETA. The separate accelerated status simulator uses PLACED at 0s, ACCEPTED at 15s, PREPARING at 45s, OUT_FOR_DELIVERY at 90s and DELIVERED at 120s. Cancellation is terminal and allowed only before preparation.

Veg excludes egg and meat. Jain requires vegetarian and jain_friendly. Eggetarian allows egg and vegetarian. Nonveg accepts any class. Exclusions are normalized, unioned and enforced again at placement. Supported catalogue allergens are peanut, tree_nut, dairy, gluten, soy, egg and shellfish. Unknown exclusions and missing labels fail closed. Empty lists mean no listed allergens. This synthetic data cannot establish medical safety.

## Submission verification records

Run the real service first, then use a new report label for each independent evaluation. Set EVAL_IDS to a comma-separated list of intent numbers for a targeted run. The script resumes an existing label by skipping recorded cases. A count of 0 refreshes summary arithmetic only. The browser test needs Chrome or a Playwright browser channel configured with BROWSER_CHANNEL.

```sh
npm run eval -- http://127.0.0.1:3000 my-run 40
npm run dialogue -- http://127.0.0.1:3000
npm run browser -- http://127.0.0.1:3000
```

The [evaluator](scripts/eval.ts) creates a new account per case with a ₹2,000 default, streams the real agent and checks tool calls, persisted cart, order count and original catalogue. An ordering task requires a nonempty matching cart and a current preview. The evaluator never consents. A question or grounded refusal may satisfy an applicable intent. It records failed cases, model-reported usage, average calls, wall latency and violations. Free-tier retries count toward latency. Cost uses uncached list-price equivalents of $0.33/M input and $0.71/M output for [Groq GPT OSS 120B](https://console.groq.com/docs/model/openai/gpt-oss-120b). For [Groq GPT OSS 20B](https://console.groq.com/docs/model/openai/gpt-oss-20b) the estimates use $0.17/M input and $0.36/M output. Missing usage is excluded and explicitly flagged. This is an estimate, not an invoice.

| Run | Passed | Mean tools | Mean elapsed | Reported tokens in / out | Estimated USD |
|---|---:|---:|---:|---:|---:|
| [Initial six](results/baseline.json) | 4/6 | 1.83 | 1.34 s | 19,322 / 971 | 0.0071 |
| [First 27 attempts](results/first27.json) | 16/27 | 2.04 | 15.68 s | 91,450 / 4,968 | 0.0337 |
| [Combined official cases](results/final.json) | 26/40 (65%) | 2.10 | 16.18 s | 147,062 / 7,368 | 0.0438 |

All three reports measured **zero** diet, allergen, explicit budget, unauthorized order, injection and catalogue violations. These are observations on the tested paths, not a safety guarantee or a prediction of the official score. No billing was enabled. The first run hit two HTTP 429s. The combined report retains cases 1–25 from the first 27 and runs 26–40 on the updated agent with the 20B model, after 120B quota failures on 26 and 27. It spans two builds and is not a single-version benchmark. Cases 2 and 21 yielded no usage. Costs include only reported tokens. Do not sum overlapping reports.

All 14 combined-run misses are retained.

- 2 and 21 encountered a provider interruption and a rate limit respectively.
- 5, 15, 20, 29 and 34 had no matching open-city inventory for the required paneer biryani, chicken biryani or dessert. None received ordering credit. A distinct ₹2,401 browser and SDK test checked the second approval.
- 9 offered choices without building the cart. 37 searched the word Jain literally despite matching diet flags. Search now recognizes standalone diet labels, with a regression test.
- 10, 17, 19 and 38 failed the strict refusal/alternative matcher, including Hindi refusals and an English “couldn’t find” response. 40 treated an allergy conflict as unavailability. These scores remain unchanged. Empty search results now give the model explicit exclusion context.

The separate public [dialogue baseline](results/dialogue-baseline.json) passed 3/6 turns. The [follow-up](results/dialogue.json) passed 6/6, including a single-item edit after empty-cart clarification, a removal, an unauthorized checkout request, an unseen paraphrase and a milder swap. The assistant now selects the quantity tool for unambiguous single-line edits and previews successful changes before further inference. The test observed 7–30 streamed chunks per turn. A separate browser test used synthetic speech input.

A [targeted public rerun](results/followup.json) passed 4/4 automated checks on 2, 21, 37 and 40. The original 40-case score above is unchanged. Manual review caught two limitations the scorer missed. Case 37 chose two portions without an explicit count. Case 40 correctly refused egg, then suggested an unverified alternative. The agent now defaults new lines to a single portion without quantity evidence. When it recognizes a named profile allergen conflict it makes a profile-filtered MCP search and uses read-only tools for that turn. These language heuristics remain imperfect. Only catalogue-backed cards and server checks should guide checkout.

[Final review of cases 37 and 40](results/review.json) passed both checks. The Jain meal included one portion each of two different dishes, ₹629 in total, so an open-ended request can still produce multiple dishes. The egg conflict triggered a catalogue search, a refusal and an offer to find another dish, with no cart changes. Neither retest substitutes for a fresh full benchmark.

### Follow-up checks on the original submission

The 26/40 score is unchanged. The 14 misses break down as follows.

| Cases | Finding and disposition |
|---|---|
| 2, 21 | Provider interruption or throttling. Both passed the earlier public rerun. Warm instances now remember default Groq cooldowns across turns. |
| 5, 15, 20, 29, 34 | Inventory audit confirmed no matching open-city dish. Empty searches now offer filtered alternatives after a cuisine-only miss or repeated name misses. No automatic substitution. |
| 10, 17, 38 | No compatible local Chinese meal under the supplied exclusions. The previous refusal scorer missed some phrasing. Case 38 now retrieved an alternative, asked for approval and left the cart empty. |
| 19, 40 | Egg conflicts. The earlier agent sometimes gave a Hindi refusal or treated the conflict as unavailability. The read-only conflict guard and public retest of 40 are documented above. |
| 9, 37 | Diet search or selection failed. The earlier diet-label fix addressed 37. For 9 the compact result still omitted dietary evidence. Results now carry diet, Jain flag and listed allergens. |

The [two-case local probe](results/quality.json) passed 38 and reproduced 9. The [post-fix case 9 rerun](results/quality-diet.json) produced a single compatible D0802 and a ₹184 preview. These targeted tests used eight live provider requests in total, including throttled attempts. They do not constitute a new full benchmark. No evaluator criteria changed.

Production configuration was checked using deployment metadata and variable names only. GROQ_API_KEY was configured without LLM_MODEL or other provider overrides. The default is openai/gpt-oss-120b, with openai/gpt-oss-20b during prolonged or repeated rate limiting. Cooldowns apply per warm instance. An explicit LLM_MODEL disables automatic switching.

Original local verification passed 15 tests and the production build. The public SDK test checked all ten tool schemas through discovery, real invocation, concurrent confirmation, replay and ownership. Incognito Chrome checked signup, saved profile and bag isolation, mobile and desktop checkout, live ACCEPTED updates, cancellation, reload and the two-stage high-value flow. A synthetic recognition event populated the editable composer. To repeat the account check run `node --import tsx scripts/account-browser.ts https://twiggy-genie-taupe-one.vercel.app`.

## Completion and limitations

- [x] Account isolation, catalogue, deterministic constraints, cart, price, ETA, cancellation and restart-safe history
- [x] Eight mandatory tools and quantity and swap tools through the official SDK
- [x] Real agent, streaming, tool trace, editable preferences, desktop and mobile UI, approval controls
- [x] Free Vercel, Neon and Groq integration, public MCP and browser checks
- [x] Automated commerce and adversarial SDK tests

- [x] Order status pushed into chat over SSE, delivered meal preferences and IST hour context
- [x] Dictation and speech synthesis in supporting browsers, with text input and manual review
- [ ] Group ordering

The microphone fills the composer without sending. The speaker control reads the most recent reply when supported. Recognition may use browser vendor services and requires microphone permission. Physical audio capture and playback have not been tested. Hindi and Hinglish rely on the multilingual model, and response language can drift. Browser speech input defaults to en-IN.

Model availability, multilingual heuristics, inventory gaps and free quotas affect task success. Some requests have no matching dish in the user's city. No cross-city substitution is allowed. Review totals and labels before pressing confirm. The web UI requires a button even if a user types yes. Account history is stored in a single database row, IP rate limits are per instance, and this demonstration has no password recovery or verified email. See [architecture](ARCHITECTURE.md) for trust assumptions.

## AI usage log

OpenAI Codex inspected the supplied files, designed and wrote the implementation, original SVG illustrations, tests, scripts and documentation, ran the verification commands and used authenticated deployment tools under the owner's authorization. Groq hosted the tool-calling runtime and evaluation responses. The owner supplied the challenge files and provider access. No evaluation IDs or expected answers are given to the agent. Reports record observed outputs, including failures.

## Agent recovery and reproducibility

```mermaid
flowchart LR
  Chat --> Policy[Request policy]
  Policy --> Agent[Turn orchestration]
  Agent --> Executor[Bounded tool executor]
  Executor --> MCP --> Store[Transactional account state]
  Executor --> Trace[Trace events]
```

Install with `npm ci --ignore-scripts` and run `npm test` and `npm run check`. The project targets Node 24. Windows verification on Node 24.24.0 passed the build and 23 tests. The PostgreSQL lock test was run separately on the earlier release. Model behaviour was exercised with fixtures only. Connections, discovery and tool requests have 12-second SDK deadlines. An ambiguous write must be checked against the current cart or order history before retrying.

Collect only the data payloads of SSE **trace** events for a single turn into a JSON array. Run `node --import tsx scripts/replay.ts trace.json` to validate sequence and reconstruct tool outcomes. Do not log the full SSE stream, which also contains arguments and results. Replay never issues tool calls or reproduces model text.

For concurrency checks, set TWIGGY_TEST_DB privately to a dedicated local PostgreSQL URL for an empty database named twiggy_test. Run `node --import tsx tests/postgres.ts`. It retains synthetic accounts and briefly locks the test table. On PostgreSQL 18, 16 parallel version increments, one rollback and two competing edits took 113 ms before and 127 ms then 106 ms after. Timings cover correctness probes only. The separate lock test expects SQLSTATE 55P03 then a successful write. Each account still serializes writes through one JSON row.
