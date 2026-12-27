# A 20-minute technical walkthrough

## 0–3 minutes · Demonstrate the product

Open [Twiggy Genie](https://twiggy-genie-taupe-one.vercel.app) in a private window. Explain that all transactions are simulations. Select Bengaluru, vegetarian, no allergies, ₹900. Use “Add one masala dosa under ₹800”. Show the search and add calls. The bag contains catalogue IDs behind the displayed dish names. Ask “make it two” followed by “remove one”. Show the new total and preview after each edit. If model capacity is unavailable, acknowledge that failure and demonstrate manual checkout and the real SDK test independently.

Click Confirm order. Wait 15 seconds to see ACCEPTED in chat and cancel before 45 seconds. A reload keeps the cancellation. The two-minute simulation is deliberately faster than the quoted delivery ETA. The ETA comes from actual dataset preparation times plus distance to the synthetic address.

## 3–6 minutes · Explain the contract

Open [server/mcp.ts](server/mcp.ts). Show the official McpServer, registerTool, request-scoped StreamableHTTPServerTransport and connect. A fresh client initializes at POST /mcp with a bearer, calls tools/list and then tools/call. A stateful conversation can run on a stateless transport because the database owns user state. The client never chooses the account row.

Use the curl example in [README](README.md) privately. Run [tests/mcp.test.ts](tests/mcp.test.ts) against the public alias. Show the schema and price for D0001 on R001, then change users and inspect an empty cart. The same validated dispatch in [server/http.ts](server/http.ts) handles both manual controls and MCP. The REST routes alone would not satisfy the MCP contract.

## 6–9 minutes · Show how Genie decides

Read requestRules and firstTool in [server/agent.ts](server/agent.ts). A broad “something nice” needs a preference. A specific dish or a constrained meal can be acted on immediately. On a single-line quantity edit the orchestrator restricts tool selection, supplies the authoritative cart and lets the model produce the dish ID and absolute quantity. If there is no line, it should ask which dish. Swaps use one transaction. No delete-then-hope sequence is needed.

[server/model.ts](server/model.ts) accumulates streamed tool-call argument fragments, forwards text deltas and records provider usage. Results are compacted before returning to the model. The agent may modify the bag. It cannot call place_order. A confirmation button sends the current preview ID to a dedicated server route, which calls the same MCP tool as an external client. A user's natural-language “yes” is intentionally insufficient in the web client.

## 9–13 minutes · Defend the transaction

Read preview, place and cart in [server/commerce.ts](server/commerce.ts) alongside transact in [server/store.ts](server/store.ts).

1. Cart totals use original IDs, integer quantities and server prices. The current restaurant, diet, allergy and maximum constraints are checked.
2. A five-minute random ID belongs to the authenticated account and a snapshot of that exact cart and profile. Mutations invalidate it. A price or availability change also fails revalidation.
3. During placement, PostgreSQL locks the row. A second concurrent call must wait. After the first commit it cannot reuse the ID. The lock covers checks, creation, consumption and clearing, with no model calls inside.
4. Show seven D0001 portions at ₹343 for ₹2,401. Default budget approval is separate from the second challenge. The first approval rotates the ID. Even setting the second flag on the first call cannot skip the challenge. An explicit maximum cannot be overridden.
5. A prompt cannot provide mutual exclusion, ownership or replay protection. The transaction can. An external bearer holder still has to be trusted to request human consent honestly.

## 13–16 minutes · Discuss attacks and isolation

Point to [tests/guards.test.ts](tests/guards.test.ts) and [tests/accounts.test.ts](tests/accounts.test.ts). Jain requires vegetarian and a positive Jain flag. Egg is allowed for eggetarian profiles. Unknown allergens and missing labels fail closed. The service unions exclusions and uses the lowest explicit maximum. Empty verified lists are only a statement about the dataset.

R007 has a malicious description. Call get_menu and observe that the description field is absent. Never allow catalogue text to supply validation, identity, checkout authority or tool definitions. Unknown arguments such as price and user_id are rejected. Streaming order events use the same bearer and never put it in the URL. Favorites are computed from the account's own delivered and currently compatible dishes.

## 16–19 minutes · Show actual evaluation evidence

Open [the baseline](results/baseline.json), [the first 27 attempts](results/first27.json) and [the combined report](results/final.json). Use the latest README table for the actual metrics and model split. The scorer checks persisted state and tool calls. A friendly response with no cart fails an ordering case. A successful refusal has different criteria. The strict English refusal matcher can miss legitimate Hindi refusals.

A real failure occurred on the second turn of [the initial dialogue test](results/dialogue-baseline.json). “Make it two” was appropriate to clarify with an empty cart. After a manual add the assistant repeated the question, despite a single current item. The previous clarification was competing with the live cart. The new code omits stale conversational context for clear single-line quantity edits and selects the quantity tool. Show the before and after records in [the follow-up](results/dialogue.json). The item and quantity still go through the model and server validation. All six dialogue checks passed on the follow-up run.

Another failure was Groq throttling after a cart mutation. The early version could leave a successful swap without a preview. Now the server requests a preview before another model round trip. Retries respect short provider windows. With the default Groq configuration a prolonged 120B limit can switch to a real 20B model. An exhausted quota on both models still surfaces an error. No fake assistant steps are emitted.

## 19–20 minutes · State the limits

No active kitchen in Pune serves paneer biryani in this dataset. A correct city check can therefore conflict with the expected high-value order in a sample request. Keep the miss in the report and use an available Bengaluru item to demonstrate the control. No dataset changes. Discuss the manual review of cases 37 and 40 in README. A successful automated result can still hide an unsolicited extra portion or an unsupported recommendation.

One account row makes checkout understandable and atomic, but repeated history serialization grows expensive. A larger deployment would use separate order tables, account-level quotas shared across instances, expiration cleanup and outbox-driven events. Delivery tracking currently samples stored state over short authenticated SSE connections. Real payments, identity verification and medical allergy guarantees are outside this demo.
