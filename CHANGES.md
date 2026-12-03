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


## Part 1 — Feedback and fixes

| ID | Issue | Details | Status | Notes |
|---|---|---|---|---|
| F1 | Use the supplied fixtures exactly | - `extraction.json` differs from the supplied fixture.<br>- Brand profile differs from the supplied profile.<br>- Logan Square is missing.<br>- Sunday hours incorrectly show as open.<br>- November's commitment is missing.<br>- The service must read the supplied files unchanged.<br>- Code must interpret the extracted data; don't modify the fixtures to fit the implementation. | Done | Updated `DEFAULT_NORTHSIDE_PROFILE` with `loc_wicker` (closed Sun), `loc_logan` (`openingHours: {}`), and `2026-11: 900` commitment; added DB-driven location/hours display, multi-location & date-range extraction, and default location fallback. |
| F2 | Nothing the brand stated may be lost or replaced | - Both drafts had an empty closing line; the exact CTA was lost: `"Come taste it with us on December 12th!"` (**Done**).<br>- The ad-video draft incorrectly listed its deliverable as an `"Instagram Reel"` (**Done**).<br>- `"Pay each creator $15,000"` was replaced with `$60` (**Review**).<br>- `"In January"` was incorrectly interpreted as December (**Done**).<br>- `"2 UGC creators"` became `4` (**Done**).<br>- A brief requesting two campaigns produced only one (**Done**). | Done | Fixed CTA dedup, ad-video deliverable, month/year extraction, scoped creator counts, and multi-campaign extraction; confirm whether brief pay rate should override brand profile default. |
| F3 | A brief that asks for nothing should not create a campaign | - Test brief: `"Hello there, we love noodles 123."`<br>- Application generated an in-store draft without a location.<br>- Irrelevant or insufficient briefs should not generate campaigns. | Done | Stopped falling back to `in_store` when no campaign signals exist and reject empty mechanisms in planner. |
| F4 | Never exceed the month's budget silently | - Two drafts with 6 and 8 spots reserved `$720` together when only `$700` was available in December.<br>- Both campaigns launched despite exceeding the budget.<br>- A campaign from a second build also launched while still showing `$700` available.<br>- Budget enforcement is required across multiple drafts and builds. | Done | Summed launched `maxReserved` per `(brandId, campaignMonth)` and blocked `launchDraft` with `ConflictError` when over remaining budget. |
| F5 | Launch only what the brand approved | - A newly generated draft with an unconfirmed spot assumption launched without approval.<br>- A draft approved at 2 spots was edited to 9 spots, retained its approval, and launched. | Done | Require `approved` status in `launchDraft` and reset `approved` drafts back to `draft` when edited without `approve: true` in `previewDraft`. |
| F6 | Retries must be safe | - Two identical build requests without an idempotency key created two builds.<br>- The same idempotency key with a different brief silently returned the first build. | Done | Throw 409 Conflict when reusing an idempotency key with a different brand/brief, deduplicate by `(brandId, brief)` when no key is sent, and send `Idempotency-Key` from frontend. |
| F7 | Reject invalid input | - A preview request with `spots: -5` was accepted and saved. | Done | Added `.nonnegative()` to `spots` in `previewSchema` (`draft.routes.ts`). |
| F8 | Plan for the goals | - Drafts planned `0.5` for Store visits (required `3`) and `1.5` for Ad videos (required `12`).<br>- Revisit creator counts and explain how they were decided. | Done | Added 3-column spots table (Min Spots, Max Spots per budget, Req Spots to achieve goal) in the center of each draft card, moved action buttons to the right, and added a note explaining the default of 1 spot. |
| F9 | Builds that never finish | - Decide and document what happens when extraction never returns or the server restarts while a build is processing.<br>- Handle these cases or explicitly explain why the limitation is accepted. | Done | Added `EXTRACTION_TIMEOUT_MS` (default 30s) in `BuildWorker` and `failStuckBuilds()` on `createApp` startup to mark interrupted `queued`/`processing` builds as `failed`. |
| F10 | Keep documentation in sync with code | - Update the breaking-cases list.<br>- Mark each case as tested, handled, or accepted (with a reason).<br>- Rank cases by impact and add any new cases discovered during fixes.<br>- Remove committed `dist/`, the local database file, and `.DS_Store` files. | Done | Updated `.gitignore`, untracked `dist/`, `northside.db`, and `.DS_Store`, and added ranked Breaking Cases section below. |

## Part 2: Correction from the brand

Wicker Park is closed for renovation from December 8 to 14. No store visits can happen on those days.

### How we handled it

- **Case 1 — Existing launched campaigns:**
  Instead of adding a static flag in the database, we check each launched `in_store` campaign's dates against the location's closed periods live when loading campaigns (`GET /api/campaigns`). If there is an overlap, the campaign card is highlighted with a **Closed Period Conflict** warning. This stays automatically up to date whenever closed periods are added or changed.

- **Case 2 — New brief completely inside the closed period (e.g., Dec 8–14):**
  During build planning, if an `in_store` campaign falls completely inside a location's closed period, we block only that `in_store` draft and let any other campaigns in the brief (such as ship-to-home / `product_seeding`) proceed normally, with a note explaining why the `in_store` campaign could not be created. If the brief only had that `in_store` campaign, the build fails with the closure conflict message.

- **Case 3 — New brief partially overlapping the closed period (e.g., Dec 1–31):**
  When an `in_store` campaign spans both open and closed days, we allow the draft to be created, show a **Closed Period Overlap** warning with the location and closed dates, and give the user two choices:
  1. **Acknowledge & proceed:** Check **"I acknowledge the closed period"** to enable **Approve Draft** and schedule visits outside the closed dates.
  2. **Auto-split:** Click **Auto-Split Around Closed Period** (`POST /api/drafts/:id/split`) to automatically split the campaign into separate open-window drafts (e.g., Dec 1–7 and Dec 15–31) and remove the overlapping draft.

## Change Request

**Implemented:** Added post-build draft editing (`PATCH /api/drafts/:id` with `'brand_edit'` provenance), configurable `maxSpotsPerCampaign` (default `6`) validation, brand profile replacement (`GET`/`PUT /api/profiles/:brandId`), synchronous build rebuilds (`POST /api/builds/:id/rebuild`) with change reports and blocker preservation, and corresponding frontend UI modals/controls.

### Part 3: Day 2 Change Request

#### Requirements
- **Draft Editing:** Brands can edit any draft field after a build (`PATCH /api/drafts/:id`).
- **Profile Replacement:** Brands can replace their profile (`PUT /api/profiles/:brandId`), including default pay rates and monthly commitments.
- **Build Rebuild:** Brands can request a build's drafts to be rebuilt against the current profile and validation rules (`POST /api/builds/:id/rebuild`).
- **6-Spot Limit:** New validation rule enforcing a maximum of 6 spots per campaign (`MAX_SPOTS_EXCEEDED`).

#### Rebuild Rules & Design Decisions
- **Provenance Preservation:** Keep every value stated in the brief (`brand_brief`) or explicitly edited by the brand (`brand_edit`). Recompute every value derived from the profile, defaults, or calculations (`brand_profile`, `system_default`, `explicit_assumption`, etc.).
- **Blocker Reporting:** Apply current validation rules (including the 6-spot limit). If a brand-set value breaks a rule, preserve the value and report it as a blocker—never change it silently.
- **Change Report:** Return a structured report listing each changed field (`field`, `oldValue`, `newValue`, `reason`) along with the resulting effects on goals and budget.
- **Open Design Choices:**
  - Launched drafts are frozen and skipped during rebuilds.
  - Rebuilds run synchronously (`POST /api/builds/:id/rebuild`) using the cached `extractionResult` on the `BuildRecord`.

## Breaking Cases (Ranked by Impact)

| Rank | Case | Status | Details / Reason |
|---|---|---|---|
| 1 | **Brand-set values violating new rules on rebuild (e.g., `spots > maxSpotsPerCampaign`)** | **Tested** | `rebuildBuild` preserves `'brand_brief'` / `'brand_edit'` values without silent clamping and surfaces `MAX_SPOTS_EXCEEDED` as a blocker in `validationResults` and the rebuild report. |
| 2 | **Editing or rebuilding already-launched drafts** | **Handled** | `editDraft` throws `409 Conflict`; `rebuildBuild` skips `launched` drafts (`skippedLaunchedDraftIds`) so live campaigns are never mutated. |
| 3 | **In-store campaign overlapping location `closedPeriods`** | **Tested** | Fully closed campaigns are blocked during build; partial overlaps attach `closureConflict` (with `splitDraft` available) and are dynamically recomputed on `GET /api/campaigns`. |
| 4 | **Monthly budget exceeded across concurrent/launched campaigns** | **Tested** | `validateDraft` flags `BUDGET_EXCEEDED` (`maxReserved > availableMonthlyBudget`); `LaunchService` checks total launched commitments before launch. |
| 5 | **ChromaDB unavailable in local/CI environments** | **Handled** | `SemanticExtractor` and `indexBrandProfile` degrade gracefully to regex/dictionary extraction without failing builds. |
| 6 | **Rebuild after `splitDraft` on a closed-period draft** | **Accepted** | `rebuildBuild` updates each split draft individually from its current fields and `BrandProfile` rather than re-splitting from the original `extractionResult`; acceptable since split windows are user-confirmed. |
