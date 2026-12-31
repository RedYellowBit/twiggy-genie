# Twiggy Genie · Recovering a lost checkout response

**One order, two attempts, one receipt.** The submitted version already consumed a checkout confirmation once. If a response was lost after commit, the next attempt failed because the confirmation had been spent. This experiment lets a caller recover the result of the original operation.

![A committed simulated order times out, then the same operation returns its saved receipt](recovery.gif)

The 12-second animation replays four diagnostic events from a local PostgreSQL integration test. The timeout was injected after commit. Playback is slowed for readability. No restaurant, payment service or hosted model participated.

## What changed

The starting point was [531d24b](https://github.com/RedYellowBit/twiggy-genie/commit/531d24b8c5283f0b806e15ec75f8ec19e395df87). Its 23 tests already covered fragmented Chat Completions arguments, missing stream terminators, malformed batches and duplicate identifiers. The existing account lock and single-use checkout rules stay in place.

![Stream validation, customer approval and the PostgreSQL claim and replay transaction](architecture.png)

[Mermaid source](architecture.mmd)

- **Stream boundary.** The Chat Completions path keeps the existing indexed SSE assembler and requires `[DONE]`. It rejects unsuccessful finish reasons, changing IDs and late choices. The separate `dispatchResponses` adapter consumes decoded OpenAI Responses events, checks item identity and argument completion, and compares calls with the final completed snapshot. The running chat route still speaks Chat Completions. No hosted Responses API was tested.
- **Authority.** The host parses and validates every call in a batch against strict Zod schemas before any dispatch. The model cannot place, cancel, track or confirm orders. The authenticated customer confirms a server-issued preview. Cart consistency, budget and second-confirmation checks still run in the commerce layer.
- **Identity.** The bundled client sends a UUID per chat turn. Each keyed cart edit uses the turn UUID and mutation position, independent of provider call IDs. Checkout defaults to a stable ID derived from the confirmation. The next approval challenge has a new confirmation. Direct checkout clients can supply an explicit `operation_id` of 16–96 letters, digits, underscores or hyphens. Keep the original key and payload for a retry. Use a new key for new intent.
- **Storage.** After authenticating and locking the account, the server inserts a claim with a primary key on account and operation. A matching committed claim returns its stored JSON. Different tool arguments or approvals conflict. The order and receipt commit together. A pre-commit worker exit rolls both back. A post-commit exit leaves the receipt available for a fresh process. PostgreSQL lock waits are bounded at three seconds. SQLite uses a local write transaction.
- **Recovery.** A transport failure on the bundled keyed path permits one immediate retry with the same identity. A second transport failure remains unresolved until the caller retries. A domain rejection stops execution. The `twiggy.checkout` diagnostics channel exposes a hashed correlation, tool, state and decision. No raw session token, confirmation or order contents appear in the trace.

## Measurements

Windows, Node 24.24.0 and loopback PostgreSQL 18. The unchanged baseline recovered **0/50** lost receipts with **0** duplicate orders. Its standalone first-call p50 was 0.988 ms. Timing varied across runs, so the comparison below alternated legacy and keyed paths on the same instance, with five warmups and 50 measured synthetic accounts per path. Each account ordered one item. The harness retained the initial result for comparison, discarded it from the simulated caller's perspective, retried once and counted stored orders.

| Checkout path | Identical receipts recovered | Extra orders | First p50 / p95, ms | Retry p50 / p95, ms |
|---|---:|---:|---:|---:|
| Legacy, unkeyed | 0/50 | 0 | 3.586 / 4.358 | 2.417 / 2.851 |
| Keyed | 50/50 | 0 | 5.453 / 6.838 | 4.090 / 5.303 |

Repeating the experiment on a fresh cluster with the documented runner reproduced 0/50 versus 50/50 recoveries and zero extra orders in both arms. Legacy first-call p50 / p95 was 2.443 / 3.760 ms and keyed was 3.887 / 5.632 ms. Retry p50 / p95 was 1.591 / 2.370 ms and 3.193 / 4.620 ms respectively.

The median first operation cost an additional **1.867 ms** in the first paired run and **1.444 ms** in the second. Legacy retries returned an error. Keyed retries returned the original receipt. The benchmark uses nearest-rank percentiles around the server execution function, excluding account creation, preview, model latency, HTTP and the order-count check. These are local observations, not throughput or production latency guarantees.

**Verification.** 39 automated tests passed, including the original 23. Type checking and the Vite build passed. Separate PostgreSQL integration checks exercised rollback, lock timeout, 16 simultaneous attempts for one operation, conflicting payloads, cross-account access, logout, a lost cart reply through real localhost MCP, changed provider IDs, repeated HTTP confirmation and process exit on both sides of commit. One claim executed and 15 returned the same receipt. Both crash scenarios recovered with one order.

## Reproduce

Use a clean worktree, Node 24 and an unprivileged local PostgreSQL 18 installation. The included Python runner starts a disposable loopback-only cluster with a random password and stops it after the tests. Install Python 3.10+ and put the PostgreSQL binaries on PATH, or set `PG_BIN` to the installation's bin directory. Leave model keys, TEST_URL, MCP_BASE_URL and DATABASE_URL unset. Run from the project root.

```sh
npm ci
npm test
npm run build
python scripts/local-postgres.py
```

The runner prints the failure checks, trace and paired measurements. To regenerate the GIF, install Chrome and FFmpeg, then run `node scripts/recovery-demo.mjs`. The renderer checks the event order, correlation and final order count before reading the sanitized trace from `tmp/recovery.json`.

## Boundaries

This is a local food-order simulation. Only the database mutation and its receipt share a transaction. A remote restaurant or payment provider needs its own durable idempotency key or a way to query an existing order before retrying. There is no exactly-once guarantee for external effects.

The model's entire conversation is not a transaction. A valid multi-call batch can partially succeed at runtime. Cart retries assume the same logical mutation order. A new browser submission creates a new turn. Lost turn IDs cannot be inferred from similar text. Direct unkeyed MCP calls retain legacy behavior. The automatic keyed path is disabled for a custom MCP base URL. Read-only tools can return newer data. A replay returns the historical receipt, so use order tracking for current status. Receipts can contain customer information and have no retention policy yet. Use only synthetic accounts. Traces are process-local unless a subscriber records them.

Design references include [OpenAI function calling](https://developers.openai.com/api/docs/guides/function-calling) for stream events and [AWS on safe retries](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/) for caller intent, conflicting parameters and atomic persistence.
