# CHANGES.md

## Implementation Phases

| Phase | Description | Status |
|---|---|---|
| Phase 1 | Repository inspection and implementation plan | Completed |
| Phase 2 | Project setup and application skeleton (`package.json`, `tsconfig.json`, `vitest.config.ts`, Express + static frontend) | Completed |
| Phase 3 | Data models (`campaign.types.ts`), Northside Noodle fixtures, `BriefExtractor` interface, and `FixtureExtractor` | Completed |
| Phase 4 | Campaign planner, business rules (`CampaignValidator`), `BudgetCalculator`, `GoalCalculator`, and `America/Chicago` date/timezone utilities | Completed |
| Phase 5 | SQLite persistence (`node:sqlite`), repositories (`build`, `draft`, `campaign`, `profile`), and transactional `BuildWorker` | Completed |
| Phase 6 | Express API endpoints (`/api/builds`, `/api/drafts`, `/api/campaigns`) and `BuildService` / `LaunchService` | Completed |
| Phase 7 | Unit tests (11 tests) and API integration tests (6 tests) covering happy paths, slow/failed extraction, idempotency, validation, budget conflicts, and launch safety | Completed |
| Phase 8 | Plain HTML/CSS/JS frontend (`frontend/`) served by Express on the same origin | Completed |
| Phase 9 | Documentation (`README.md`, `CHANGES.md`) and final build & test verification | Completed |

## Detailed Change Log

### Initial Implementation (2026-12-02)

- **Project & Build Setup:** Created root `package.json` (`npm start`, `npm test`, `npm run build`) and `backend/` TypeScript + Vitest + Express + Zod configuration.
- **SQLite Driver (`node:sqlite`):** Used Node.js built-in `node:sqlite` (`DatabaseSync`) instead of `better-sqlite3` because `better-sqlite3@11.10.0` failed native C++ compilation against Node.js v26.13.1 V8 headers. `node:sqlite` provides the same synchronous SQLite API, transactions, and unique constraints with zero native compilation.
- **Extractor & Fixtures:** Added `backend/fixtures/profile.json`, `brief.txt`, `extraction.json`, `BriefExtractor` interface, and `FixtureExtractor` supporting `normal`, `slow`, and `fail` modes.
- **Business Rules & Planner:** Implemented `CampaignPlanner`, `CampaignValidator`, `BudgetCalculator`, `GoalCalculator`, and `America/Chicago` date/timezone utilities with injectable `Clock`.
- **Persistence, Worker & API:** Implemented SQLite schema (`builds`, `drafts`, `campaigns`), repositories, transactional `BuildWorker`, `BuildService`, `LaunchService`, and Express routes.
- **Tests:** Added 11 unit tests and 6 API integration tests covering happy paths, slow/failed extraction, idempotency, validation, budget conflicts, repeated launches, and launch mismatches.
- **Frontend:** Built plain HTML/CSS/JS interface in `frontend/` served by Express on the same origin.

## Changes

- **Moved Brand Profile to SQLite (`brand_profiles` table):** Added `brand_profiles` table in `backend/src/config/database.ts`, updated `ProfileRepository` in `backend/src/repositories/profile.repository.ts` to seed and query brand profiles from SQLite, updated `backend/src/app.ts` and unit tests, and removed `backend/fixtures/profile.json`.
- **Launch Popup Modal & Launched Campaign Records:** Replaced the bottom launch box with a `<dialog>` popup modal in `frontend/`, added `findAll()` to `CampaignRepository`, `listCampaigns()` to `LaunchService`, and `GET /api/campaigns` to `campaign.routes.ts` so all launched campaigns persisted in SQLite are displayed in the UI.
- **Combined Campaign Summary:** Added `CombinedBuildSummary` in `campaign.types.ts`, `calculateCombinedBuildSummary()` in `budget.service.ts`, returned `combinedSummary` from `GET /api/builds/:id/drafts`, and rendered a **Combined Campaign Summary (Both)** card in `frontend/js/app.js` that recalculates whenever spots change.
- **Stricter Zod Request Validation:** Updated `createBuildSchema` (`backend/src/routes/build.routes.ts`) and `previewSchema`/`launchSchema` (`backend/src/routes/draft.routes.ts`) with `.strict()`, `brief` length/alphanumeric checks, `delayMs` and `spots` bounds, and ISO `.datetime()` validation on `expectedUpdatedAt`.
- **Semantic Retrieval & TypeScript Extraction (No LLM):**
  - Added `SentenceTransformerEmbeddingService` (`backend/src/services/embedding.service.ts`) using `@huggingface/transformers` (`Xenova/all-MiniLM-L6-v2`) for local embeddings.
  - Added `ChromaVectorStore` (`backend/src/services/vector-store.service.ts`) using `chromadb` with `brandId` isolation, configurable `topK`/`minSimilarity`, and `VectorStoreError`.
  - Added `buildBrandKnowledgeChunks` and `indexBrandProfile` (`backend/src/services/knowledge-indexer.service.ts`) with deterministic chunk IDs for idempotent indexing.
  - Added `SemanticExtractor` (`backend/src/extractors/semantic.extractor.ts`) combining ChromaDB semantic context retrieval (with graceful fallback) and deterministic TypeScript regex/dictionary extraction, preserving `normal`/`slow`/`fail` modes and provenance tracking.
  - Wired `SemanticExtractor` as the default in `backend/src/app.ts` (`EXTRACTOR_TYPE=fixture` still selects `FixtureExtractor`) and passed `brandId` from `BuildWorker` (`backend/src/workers/build.worker.ts`).
  - Added 9 unit tests in `backend/tests/unit/semantic-extractor.test.ts` (all 5 test files / 26 tests passing).
