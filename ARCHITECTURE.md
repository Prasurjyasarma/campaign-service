# ARCHITECTURE.md — Northside Noodle Campaign Service

## 1. Overview

The application converts a brand's natural-language campaign brief and existing brand profile into campaign drafts that can be validated, previewed and launched.

The system must preserve all values and instructions provided by the brand, identify assumptions, validate campaign rules, calculate budget and goal contributions, and ensure that launched campaigns match the approved drafts.

The application has two main parts:

- **Frontend:** A small interface built using HTML, CSS and vanilla JavaScript.
- **Backend:** A Node.js and TypeScript application using Express.

The frontend and backend are maintained in separate folders. The Express application serves the frontend's static files and handles the backend API requests. This allows the complete application to run using one startup command.

### Technology choices

| Component | Technology | Purpose |
|---|---|---|
| Runtime | Node.js | Runs the backend |
| Language | TypeScript | Typed backend implementation |
| HTTP framework | Express | API endpoints and static frontend hosting |
| Frontend | HTML, CSS, JavaScript | Simple campaign management interface |
| Validation | Zod | Request and data validation |
| Database | SQLite | Persistent local storage |
| SQLite driver | better-sqlite3 | Database access |
| Date handling | date-fns, date-fns-tz | Date and timezone calculations |
| Testing | Vitest | Unit and integration tests |
| HTTP testing | Supertest | API endpoint tests |

The extractor will be implemented behind an interface. The required implementation will use the supplied fixture, without depending on an external LLM or API key.

---

## 2. High-Level Architecture

The application follows a modular monolith approach. The frontend communicates with the backend over HTTP, while the backend contains the business logic and data access responsibilities.

### Component diagram

```mermaid
flowchart TD
    User[Brand User]

    subgraph Application
        Frontend[Frontend<br/>HTML + CSS + JavaScript]
        Express[Express Application]

        API[API Routes]
        Static[Static File Hosting]

        Build[Build Service]
        Worker[Background Worker]
        Extractor[Extractor Interface]
        Semantic[Semantic Extractor]
        Fixture[Fixture Extractor]

        Planner[Campaign Planner]
        Validator[Campaign Validator]
        Budget[Budget Calculator]
        Goals[Goal Calculator]
        Launch[Launch Service]

        Repositories[Repositories]
        DB[(SQLite Database)]
    end

    User --> Frontend
    Frontend -->|HTTP / JSON| Express
    Express --> Static
    Express --> API

    API --> Build
    API --> Launch

    Build --> Worker
    Worker --> Extractor
    Extractor --> Semantic
    Extractor --> Fixture
    Worker --> Planner

    Planner --> Validator
    Planner --> Budget
    Planner --> Goals

    Build --> Repositories
    Launch --> Repositories
    Repositories --> DB
```

### Responsibilities

- **Frontend:** Collects campaign briefs and displays build status, drafts, validation results, budget information and launch results.
- **Express application:** Serves frontend files and exposes the HTTP API.
- **API routes:** Accept requests and return appropriate responses.
- **Build service:** Coordinates the campaign draft generation workflow.
- **Background worker:** Handles extraction and draft generation without blocking the initial API request.
- **Extractor:** Converts the brief into structured information.
- **Planner:** Combines extracted information with the brand profile to create drafts.
- **Validator:** Checks campaign rules and draft validity.
- **Budget calculator:** Calculates reserved money, expected spend and remaining budget.
- **Goal calculator:** Calculates planned contributions toward monthly goals.
- **Launch service:** Creates campaigns from approved drafts while enforcing idempotency.
- **Repositories:** Handle database operations.
- **SQLite:** Stores builds, drafts and launched campaigns.

---

## 3. Project Structure

```text
northside-campaign-service/
│
├── backend/
│   ├── src/
│   │   ├── config/
│   │   │   └── database.ts
│   │   │
│   │   ├── routes/
│   │   │   ├── build.routes.ts
│   │   │   ├── draft.routes.ts
│   │   │   └── campaign.routes.ts
│   │   │
│   │   ├── services/
│   │   │   ├── build.service.ts
│   │   │   ├── planner.service.ts
│   │   │   ├── budget.service.ts
│   │   │   ├── goal.service.ts
│   │   │   └── launch.service.ts
│   │   │
│   │   ├── extractors/
│   │   │   ├── extractor.interface.ts
│   │   │   ├── fixture.extractor.ts
│   │   │   └── semantic.extractor.ts
│   │   │
│   │   ├── validators/
│   │   │   └── campaign.validator.ts
│   │   │
│   │   ├── workers/
│   │   │   └── build.worker.ts
│   │   │
│   │   ├── repositories/
│   │   │   ├── build.repository.ts
│   │   │   ├── draft.repository.ts
│   │   │   └── campaign.repository.ts
│   │   │
│   │   ├── models/
│   │   │   └── campaign.types.ts
│   │   │
│   │   └── app.ts
│   │
│   ├── tests/
│   │   ├── unit/
│   │   └── integration/
│   │
│   ├── fixtures/
│   │   ├── profile.json
│   │   ├── brief.txt
│   │   └── extraction.json
│   │
│   ├── package.json
│   └── tsconfig.json
│
├── frontend/
│   ├── index.html
│   ├── css/
│   │   └── style.css
│   └── js/
│       └── app.js
│
├── UNDERSTANDING.md
├── ARCHITECTURE.md
├── CHANGES.md
├── README.md
└── package.json
```

The root `package.json` will provide the application startup and test commands. The backend package will contain the backend dependencies and scripts.

The frontend will remain deliberately lightweight. No separate frontend framework or development server is required for the final application.

---

## 4. Frontend and Backend Communication

The frontend communicates with the backend using HTTP requests and JSON responses.

Express will serve the frontend files and expose the API under an `/api` path.

Example:

| Request | Purpose |
|---|---|
| `GET /` | Serve the frontend |
| `POST /api/builds` | Submit a campaign brief |
| `GET /api/builds/:id` | Retrieve build status |
| `GET /api/builds/:id/drafts` | Retrieve drafts for a build |
| `GET /api/drafts/:id` | Retrieve an individual draft |
| `POST /api/drafts/:id/preview` | Preview and validate a draft |
| `POST /api/drafts/:id/launch` | Launch an approved draft |
| `GET /api/campaigns/:id` | Retrieve a launched campaign |

The frontend will only display information and send requests. It will not independently calculate budgets, validate campaign rules or determine whether a campaign can be launched.

All business decisions remain in the backend.

### Application startup

The application will be started from the repository root:

```bash
npm start
```

Express will serve the frontend and API from the same application.

The user can then open:

```text
http://localhost:3000
```

This avoids the need to start separate frontend and backend servers and avoids cross-origin configuration for the normal local setup.

---

## 5. Data Model

The main entities are Brand Profile, Build, Draft and Campaign.

### Brand Profile

Contains the supplied brand configuration:

- Brand ID and name.
- Timezone.
- Enabled campaign types.
- Locations and opening hours.
- Products and product values.
- Monthly cash budget.
- Monthly goals.
- Creator payment defaults.
- UGC video defaults.
- Turnaround defaults.
- Completion rate.
- Existing monthly commitments.

### Build

Represents one request to generate campaign drafts.

Suggested fields:

- `id`
- `brandId`
- `brief`
- `status`
- `idempotencyKey`
- `error`
- `createdAt`
- `updatedAt`

Possible statuses:

- `processing`
- `completed`
- `failed`

### Draft

Represents a proposed campaign generated from the brief.

Suggested fields:

- `id`
- `buildId`
- `campaignType`
- `creatorType`
- `locationId`
- `productId`
- `spots`
- `deliverables`
- `payment`
- `turnaroundDays`
- `campaignStartDate`
- `campaignEndDate`
- `postingDates`
- `creativeGuidelines`
- `cta`
- `provenance`
- `assumptions`
- `validationResults`
- `budgetCalculation`
- `goalContribution`
- `status`

### Campaign

Represents a launched campaign.

Suggested fields:

- `id`
- `draftId`
- `brandId`
- `campaignSnapshot`
- `launchedAt`

A unique constraint on `draftId` will prevent multiple campaigns from being created from the same draft.

---

## 6. Build Workflow

The extraction process may take between 5 and 20 seconds. The API must therefore return a response within 2 seconds rather than waiting for extraction to finish.

### Build sequence

```mermaid
sequenceDiagram
    participant User
    participant Frontend
    participant API
    participant Worker
    participant Extractor
    participant Planner
    participant Database

    User->>Frontend: Submit campaign brief
    Frontend->>API: POST /api/builds
    API->>Database: Create processing build
    API-->>Frontend: 202 Accepted + build ID

    API->>Worker: Schedule build
    Worker->>Extractor: Extract brief

    alt Extraction succeeds
        Extractor-->>Worker: Structured extraction
        Worker->>Planner: Generate drafts
        Planner->>Planner: Validate and calculate
        Planner->>Database: Save drafts and results
        Worker->>Database: Mark build completed
    else Extraction fails
        Extractor-->>Worker: Error
        Worker->>Database: Mark build failed
        Note over Database: No partial drafts saved
    end

    loop Poll build status
        Frontend->>API: GET /api/builds/:id
        API-->>Frontend: Current build status
    end

    API-->>Frontend: Completed drafts or failure
```

### Processing steps

1. Receive the campaign brief and brand ID.
2. Create a build record with `processing` status.
3. Return HTTP `202 Accepted` with the build ID.
4. Schedule the background worker.
5. Run the extractor.
6. Combine extracted values with the brand profile.
7. Generate campaign drafts.
8. Validate drafts.
9. Calculate budget and goal contributions.
10. Save the complete results in a database transaction.
11. Mark the build as completed.

If extraction or draft generation fails, the build is marked as failed and no partial drafts are persisted.

### Retry safety

The build endpoint will support an idempotency key.

When the same request is retried using the same key, the existing build will be returned instead of creating duplicate work.

The worker must also avoid processing the same build concurrently.

---

## 7. Draft Generation and Business Rules

The planner combines the extraction result with the brand profile.

The supplied Northside Noodle brief describes two campaign mechanisms.

### Draft A: In-store influencer campaign

- Campaign type: `in_store`
- Creator type: `influencer`
- Location: Wicker Park
- Deliverable: Reel
- Payment default: $60 per creator
- Turnaround default: 7 days

### Draft B: Ship-to-home UGC campaign

- Campaign type: `ship_to_home`
- Creator type: `ugc`
- Product: Chili Crunch Ramen Kit
- Product value: $28
- Deliverable default: 3 videos per creator
- Payment default: $45 per creator
- Turnaround default: 14 days

The brief's creative instructions must be preserved in both relevant drafts:

- Show the steam and the crunch.
- Do not show competitor brands on screen.
- End every video with the exact CTA: "Come taste it with us on December 12th!"

### Spots

The brief uses "a few" and "some" but does not specify exact creator counts.

One spot per campaign may be used as a provisional assumption for the initial implementation. It must be clearly marked as an assumption and confirmed or changed by the brand owner before approval and launch.

Changing spots must trigger recalculation of budget and expected goal contributions.

### Provenance

Every draft field should identify where its value came from:

- Brand brief.
- Brand profile.
- System default.
- Explicit assumption.

Values explicitly stated by the brand must never be silently replaced by profile defaults.

---

## 8. Budget Calculation

The budget calculator determines:

- Maximum reserved amount.
- Expected spend.
- Remaining budget in the campaign month.

The profile contains:

- Monthly cash budget: $2,000.
- December commitment: $1,300.

Therefore:

`$2,000 - $1,300 = $700`

The available December budget is $700 before considering the new campaign.

### Calculation

Maximum reserved:

`Pay per creator × spots`

Expected spend:

`Pay per creator × expected completions`

Expected completions are based on the profile's completion rate.

For example, with one influencer spot and one UGC spot:

- Maximum reserved: `$60 + $45 = $105`
- Expected spend: `($60 × 0.5) + ($45 × 0.5) = $52.50`

The brief's approximately $1,500 budget must be preserved separately from the profile's available December budget. The service must identify and surface this discrepancy rather than silently replacing either value.

If a plan does not fit the available budget, the service must explain the conflict and offer at least two alternatives. It must never silently exceed the budget or silently reduce the requested plan.

---

## 9. Goal Calculation

The profile contains two monthly goals:

- `adVideos`: 12
- `storeVisits`: 3

The goal calculator determines how much each campaign is expected to contribute.

### Goal rules

- `adVideos` counts videos delivered by UGC creators.
- `storeVisits` counts completed store visits, regardless of creator type.
- Shipped campaigns do not contribute to store visits.
- Store visits never count as ad videos.

Example:

If four UGC spots are planned:

- Expected UGC completions: `4 × 0.5 = 2`
- Videos per creator: 3
- Expected ad videos: `2 × 3 = 6`

Each draft will identify its applicable goal and planned contribution.

---

## 10. Validation

The validator is responsible for checking campaign rules.

Validation must be applied consistently when:

1. Drafts are initially built.
2. Drafts are previewed.
3. Drafts are launched.

### Rules

| Rule | Validation |
|---|---|
| Campaign type | Must be enabled in the brand profile |
| In-store location | At least one valid location with opening hours |
| In-store payment | Cash plus store credit must be at least $30 per creator |
| Ship-to-home | Product name and value must be present |
| Spots | Must be at least 1 |
| Turnaround | Must be between 3 and 21 days |
| Posting dates | Must fall inside campaign dates |
| Budget | Conflicts must be surfaced and resolved explicitly |

The validator should report errors rather than silently modify invalid values.

---

## 11. Preview and Launch

Before launching, the draft is validated again.

The launch operation must create exactly one campaign whose values match the approved draft.

### Launch sequence

```mermaid
sequenceDiagram
    participant User
    participant Frontend
    participant API
    participant Validator
    participant Database

    User->>Frontend: Approve and launch draft
    Frontend->>API: POST /api/drafts/:id/launch
    API->>Validator: Revalidate draft

    alt Draft is valid and unchanged
        Validator-->>API: Valid
        API->>Database: Create campaign transactionally
        Database-->>API: Campaign created
        API-->>Frontend: Campaign details
    else Draft is invalid or changed
        Validator-->>API: Validation or mismatch reason
        API-->>Frontend: Launch refused with reason
    end

    User->>Frontend: Launch same draft again
    Frontend->>API: POST /api/drafts/:id/launch
    API->>Database: Find campaign by draft ID
    Database-->>API: Existing campaign
    API-->>Frontend: Return existing campaign
```

A unique database constraint on the draft ID and transactional launch operation will protect against duplicate launches.

If the same draft is launched again, the existing campaign is returned.

If the resulting campaign would not match the approved draft, launch is refused with a clear reason.

---

## 12. API Endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/builds` | Submit a campaign brief |
| GET | `/api/builds/:id` | Retrieve build status |
| GET | `/api/builds/:id/drafts` | Retrieve all drafts for a build |
| GET | `/api/drafts/:id` | Retrieve an individual draft |
| POST | `/api/drafts/:id/preview` | Validate and preview a draft |
| POST | `/api/drafts/:id/launch` | Launch a draft |
| GET | `/api/campaigns/:id` | Retrieve a launched campaign |

The root route `/` serves the frontend.

---

## 13. Design Decisions

### Decision 1: Modular monolith

**Decision:** Use one Node.js application with separated modules.

**Alternatives:** Microservices or multiple independently deployed services.

**Reason:** The assignment is time-boxed and runs locally. A modular monolith provides separation of responsibilities without unnecessary deployment and communication complexity.

### Decision 2: Semantic + rule-based extractor behind an interface

**Decision:** Implement `SemanticExtractor` (local Sentence Transformers embeddings + ChromaDB semantic retrieval + deterministic TypeScript regex/dictionary parsing, with no LLM) as the default `BriefExtractor`, while keeping `FixtureExtractor` available via `EXTRACTOR_TYPE=fixture` and in tests.

**Alternatives:** Depend on a hosted LLM API or implement a real model integration.

**Reason:** The assignment requires a fixture and does not permit hosted services or API keys. Tests must not depend on an external model.

### Decision 3: SQLite

**Decision:** Use SQLite for persistent local storage.

**Alternatives:** In-memory storage or an external database.

**Reason:** SQLite provides persistence, transactions and uniqueness constraints without requiring a separate service.

### Decision 4: In-process background worker

**Decision:** Process builds using a background worker within the Node.js application.

**Alternatives:** Redis, a message broker or a separate worker service.

**Reason:** The extraction operation is slow, but the assignment only requires local execution. An in-process worker is sufficient for the expected workload.

### Decision 5: Static frontend served by Express

**Decision:** Use plain HTML, CSS and JavaScript, served directly by Express.

**Alternatives:** React, a separate frontend server or a frontend framework.

**Reason:** The UI is not the main evaluation target. Serving static files through Express keeps the project simple and allows one startup command without a separate frontend process.

---

## 14. Breaking Cases and Failure Handling

The following cases will be covered through implementation, tests or documented limitations.

| Failure case | Impact | Planned handling |
|---|---|---|
| Empty campaign brief | High | Reject invalid input |
| Unknown brand ID | High | Return not found |
| Extraction takes too long | High | Process asynchronously |
| Extraction fails | High | Mark build failed; no partial drafts |
| Client retries build request | High | Idempotency key |
| Duplicate worker processing | High | Prevent concurrent processing |
| Missing creator spots | High | Mark as assumption; require confirmation |
| Invalid campaign type | High | Reject during validation |
| Invalid in-store location | High | Reject during validation |
| In-store payment below $30 | High | Reject during validation |
| Missing shipped product | High | Reject during validation |
| Turnaround outside 3–21 days | Medium | Reject during validation |
| Posting date outside campaign dates | High | Reject during validation |
| Campaign exceeds available budget | High | Surface conflict and offer alternatives |
| Repeated launch request | High | Return existing campaign |
| Draft changes before launch | High | Revalidate and refuse mismatch |
| Database failure during build | High | Transaction rollback |
| Database failure during launch | High | Transaction rollback |
| Invalid timezone or date | Medium | Validate and use brand timezone |
| Concurrent launch requests | High | Transaction and unique constraint |

Statuses will be updated honestly as each case is implemented and tested. Planned handling must not be described as already tested.

---

## 15. Scaling Considerations

The initial implementation is designed for one brand and local execution.

If the system had 100 times more brands:

- Add proper authentication and brand-level authorization.
- Move from SQLite to a production database such as PostgreSQL.
- Move background jobs to a dedicated worker process and durable queue.
- Add monitoring, structured logs and metrics.
- Add database indexes and pagination.
- Introduce rate limiting and operational safeguards.

If a second service also writes to the same data:

- Use database transactions.
- Enforce unique constraints.
- Add optimistic concurrency controls where appropriate.
- Define ownership of shared records.
- Ensure that campaign launch remains idempotent.

These are future considerations, not requirements for the local assignment.

---

## 16. Known Limitations

- The extractor uses a supplied fixture rather than a real language model.
- The application supports the supplied fictional brand profile.
- The frontend is a small demonstration interface, not a full product UI.
- The background worker runs in the same Node.js process.
- Authentication, real creator management, invitations, payments and deployment are outside the assignment scope.
- The provisional one-spot assumption requires owner confirmation before launch.

The priority is correctness, safe processing, traceability, test coverage and clear communication of assumptions rather than unnecessary infrastructure.

---

## Part 3: Day 2 Change Request Updates

### New Endpoints
- `PATCH /api/drafts/:id` — Edits one or more draft fields post-build, tags `'brand_edit'` in `provenance`, recalculates `budgetCalculation`, `goalContribution`, `closureConflict`, and `validationResults`, and resets `approved` → `draft`. Rejects `launched` drafts with `409 Conflict`.
- `PUT /api/profiles/:brandId` — Replaces the `BrandProfile` (including `defaults`, `existingCommitments`, `monthlyCashBudget`, and `maxSpotsPerCampaign`).
- `POST /api/builds/:id/rebuild` — Rebuilds non-launched drafts against the current `BrandProfile` and validation rules, preserving `'brand_brief'` and `'brand_edit'` fields, recomputing profile-derived fields, surfacing rule-breaking brand-set values as blockers without silent clamping, and returning `{ buildId, drafts, skippedLaunchedDraftIds, draftReports, totalEffects, blockers }`.

### Decision Record: Day 2 Rebuild & Provenance Preservation
- **Decision:** Use per-field provenance (`'brand_brief'` and `'brand_edit'` = brand-locked; `'brand_profile'`, `'system_default'`, `'explicit_assumption'` = recomputable) rather than re-running LLM/fixture extraction on rebuild.
- **Alternatives:** Re-running extraction from scratch (risks non-deterministic drift and loses post-build `'brand_edit'` changes) or overwriting all fields from profile (violates "never lose what the brand stated or edited").
- **Why:** Deterministic, fast (synchronous), preserves brand intent, and enables exact field-level `changedFields` and `effects` diffing.

### Breaking Cases (Ranked by Impact)
| Rank | Case | Status | Details / Reason |
|---|---|---|---|
| 1 | **Brand-set values violating new rules on rebuild (`spots > maxSpotsPerCampaign`)** | **Tested** | Preserved without silent clamping; surfaced as `MAX_SPOTS_EXCEEDED` blocker in `rebuildBuild` and `validationResults`. |
| 2 | **Editing or rebuilding already-launched drafts** | **Handled** | `editDraft` throws `409 Conflict`; `rebuildBuild` skips `launched` drafts (`skippedLaunchedDraftIds`). |
| 3 | **Monthly budget exceeded across concurrent/launched campaigns** | **Tested** | `validateDraft` flags `BUDGET_EXCEEDED`; `LaunchService` sums launched commitments before launch. |
| 4 | **Duplicate / concurrent launch requests** | **Tested** | `LaunchService.launchDraft` is idempotent and uses optimistic concurrency (`expectedUpdatedAt`, `expectedSpots`). |
| 5 | **Retried build requests with/without `Idempotency-Key`** | **Tested** | Deduplicates identical retries; rejects conflicting `Idempotency-Key` payloads with `409 Conflict`. |
| 6 | **In-store campaign overlapping location `closedPeriods`** | **Tested** | Fully closed drafts blocked at build; partial overlaps attach `closureConflict` with `splitDraft` option and live check on `GET /api/campaigns`. |
| 7 | **Server restart or hanging extraction mid-build (F9)** | **Tested** | `EXTRACTION_TIMEOUT_MS` (`30000`ms) fails hung extractions; `failStuckBuilds` marks leftover `processing`/`queued` builds as `failed` on startup. |
| 8 | **Invalid input payloads (`spots: -5`, empty brief, unknown fields)** | **Tested** | Strict Zod schemas reject invalid payloads with `400 ValidationError`. |
| 9 | **ChromaDB unavailable in local/CI environments** | **Handled** | `SemanticExtractor` and `indexBrandProfile` degrade gracefully to regex/dictionary extraction. |
| 10 | **Rebuild after `splitDraft` on a closed-period draft** | **Accepted** | `rebuildBuild` updates each split draft individually rather than re-splitting from `extractionResult`. |
