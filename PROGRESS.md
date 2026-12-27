# Twiggy Genie • Dec 27
Target 23:00 IST, deadline 23:59. Simulated commerce only. No purchases.

- [x] Phase 0 read README, 40 intents, 120 restaurants, 3000 dishes. Preserve original files.
- [ ] Commerce 25 • accounts, catalogue, cart, ETA, persistent lifecycle
- [ ] MCP 20 • bearer, eval, eight SDK tools, atomic previews
- [ ] Agent 20 • streamed model → SDK client, UI, explicit checkout
- [ ] Guardrails 15 • deterministic constraints and concurrency tests
- [ ] Evaluation 10 • fresh profiles, real traces, baseline and final
- [ ] Deployment/docs 10 • public browser, MCP, repository, interview
- [ ] Optional only after core

Resume by reading this file, git status and git log. npm ci then npm test and npm run build. Local SQLite for development, PostgreSQL on Vercel. No tests run yet. Checking free DB and model access. Do not commit credentials.

Phase 1 implemented. Type check clean. D0001 smoke test priced at INR 343 and reached PLACED. Free Neon linked to Vercel. GitHub RedYellowBit/twiggy-genie created. Both bundled LLM gateways refused free inference.

Phase 2 implemented. npm test passes real SDK initialization, 9 tools, bearer rejection, isolation, concurrent placement, replay and cancellation. GitHub Models probe returned text/plain without tool calls. Dedicated model key pending.

Phase 3 implemented. Real Groq GPT OSS 120B streamed search, add and preview. Vite build and type check passed. Baseline 4/6 with two 429 failures, added retries and automatic MCP preview. Full evaluation in progress on port 3101.
