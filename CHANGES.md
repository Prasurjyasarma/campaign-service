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
