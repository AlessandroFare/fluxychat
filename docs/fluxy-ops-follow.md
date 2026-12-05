# FluxyOps follow (research clones)

Local clones stay under `docs/research/` (gitignored). Reimplement HOW. Do not paste source.

## Done

- [x] AI Search contract: `chunks` + `retrieval.filters` + Items upload; Vectorize then D1 fallback
- [x] Wrangler comments for `ai_search` / `ai_search_namespaces` (`[ai]` stays STT/TTS)
- [x] Per-tenant namespace `get` / `create` when the binding supports it
- [x] Hybrid search + match threshold + rerank/query-rewrite options
- [x] `files.search` / `files.read` return `citations`
- [x] `agent_task` that searches files must cite (lint + builder)
- [x] Room RAG `enhancePrompt` returns the same citation shape
- [x] Named views Wren-lite (columns, joins, synonyms); lookup instructions use that catalog
- [x] Unknown view-filter columns rejected
- [x] File bytes on `OPS_R2` or existing `ATTACHMENTS`
- [x] OCR via stored text, else Workers AI `toMarkdown`
- [x] Persist AI Search `itemId` after ingest
- [x] `GET /ops/sources` health in Tools and policy
- [x] `wait_for_guest` issues a scoped invite when context has the guest email
- [x] LLM-backed `agent_task`: model chooses among step-declared read-only tools; deterministic allow-list fallback when no key/model; writes stay on `tool_call` + approval
- [x] Invoice intake, production access and onboarding templates (plus incident response), with run inputs
- [x] Public `/operations` page and homepage operations section (approved 26 Oct 2026)

## Do not (standing)

- Nango (ELv2) or hosting its runtime
- Onyx `ee/` or 60 file connectors
- Cloudflare `useAgent` / re-export `agents`
- n8n node catalog / Botpress Cloud studio
- Next integration-kit cluster without an external design partner
- Relabel labs as production
- Write tools inside `agent_task`; writes are explicit `tool_call` steps with approval
- Hyperdrive until a tenant Postgres named view exists
