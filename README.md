# Northside Noodle Campaign Service

A local TypeScript/Express/SQLite service with a lightweight HTML/CSS/JS interface that converts a brand's natural-language campaign brief into validated, budget-checked campaign drafts that can be previewed and idempotently launched.

## Setup

Prerequisites:
- Node.js 22.5+ (tested on Node.js v26.13.1, using built-in `node:sqlite`)
- npm

Install backend dependencies:
```bash
npm --prefix backend install
```

## Startup

### Option 1: Standard Startup (No Docker Required)

Start the application (Express API + static frontend on `http://localhost:3000`) from the project root:

```bash
npm start
```

If ChromaDB is not running, `SemanticExtractor` automatically falls back to explicit TypeScript brief parsing.

### Option 2: With ChromaDB (Docker)

If you have Docker running, start ChromaDB (persisted to `./chroma_data`) and the backend together:

```bash
docker run --rm -p 8000:8000 -v "$(pwd)/chroma_data:/data" chromadb/chroma & CHROMA_PID=$!; trap "kill $CHROMA_PID 2>/dev/null" EXIT; npm --prefix backend run dev
```

## Tests

Run all unit and integration tests from the project root:

```bash
npm test
```

Build TypeScript:

```bash
npm run build
```

## API Endpoints

- `POST /api/builds` — Submit a campaign brief (`202 Accepted`, supports `Idempotency-Key` header)
- `GET /api/builds/:id` — Retrieve build status (`processing` | `completed` | `failed`)
- `GET /api/builds/:id/drafts` — Retrieve generated drafts for a build
- `GET /api/drafts/:id` — Retrieve a single draft
- `POST /api/drafts/:id/preview` — Update spots/confirmations, recalculate budget & goals, and revalidate
- `POST /api/drafts/:id/launch` — Idempotently launch an approved draft (`201` on create, `200` if already launched, `409` on mismatch, `422` on validation failure)
- `GET /api/campaigns/:id` — Retrieve a launched campaign

## Assumptions & Known Gaps

- **Provisional spots:** When the brief uses non-numeric phrases ("a few creators", "some creators"), the planner defaults to `1` spot per campaign, marks it as an unconfirmed assumption, and requires owner confirmation before launch.
- **Budget conflict:** The brief states ~$1,500, while the brand profile has $2,000 monthly cash budget and $1,300 existing December commitments ($700 remaining). Both values are preserved and any conflict is surfaced with resolution options.
- **Fixture extractor:** Uses `backend/fixtures/extraction.json` behind the `BriefExtractor` interface (no external LLM/API key required), supporting `normal`, `slow`, and `fail` modes.
- **Next steps:** Swap `FixtureExtractor` for an LLM-backed `BriefExtractor`, add authentication/multi-brand authorization, and move background jobs to a durable queue if scaling beyond local execution.
