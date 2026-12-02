# Architecture – Northside Noodle Campaign Service

## 1. Overview

The application will be a local backend service built using TypeScript and Node.js.

Its purpose is to convert a brand's natural-language campaign brief into structured campaign drafts using the brand profile, validate those drafts, calculate budget and goal contributions, and safely launch approved campaigns.

The application will follow a modular monolith architecture. Each responsibility will be separated into its own module, while everything runs within a single application.

The initial implementation will use a fixture-based extractor. The extractor will sit behind an interface so that a real LLM-based implementation can be introduced later without changing the rest of the application.

### Technology Choices

| Component | Technology | Purpose |
|---|---|---|
| Runtime | Node.js | Application runtime |
| Language | TypeScript | Type safety |
| HTTP framework | Express | REST API |
| Validation | Zod | Request and data validation |
| Database | SQLite | Local persistence |
| Testing | Vitest | Unit and integration tests |
| API testing | Supertest | HTTP endpoint testing |

No external API keys, hosted services, or cloud infrastructure will be required.

---

## 2. Component Architecture

The application will be divided into the following components:

- **API Layer:** Accepts HTTP requests and returns responses.
- **Build Service:** Creates and manages campaign build requests.
- **Extractor:** Converts the natural-language brief into structured information.
- **Planner:** Combines extracted information with the brand profile to create campaign drafts.
- **Validator:** Checks campaign drafts against business rules.
- **Budget Calculator:** Calculates reserved money, expected spend, and remaining budget.
- **Goal Calculator:** Calculates expected contributions toward monthly goals.
- **Build Worker:** Processes potentially slow extraction and draft generation in the background.
- **Repositories:** Handle database operations for builds, drafts, and campaigns.
- **Launch Service:** Validates and launches approved drafts safely.

### Component Diagram

```mermaid
flowchart TD
    Client[API Client]

    subgraph Application[Node.js Application]
        API[Express API Layer]

        subgraph Services[Business Services]
            BS[Build Service]
            PS[Planner Service]
            VS[Validator]
            BUD[Budget Calculator]
            GC[Goal Calculator]
            LS[Launch Service]
        end

        Worker[Background Build Worker]
        EX[Extractor Interface]
        FIX[Fixture Extractor]

        subgraph Data[Persistence Layer]
            BR[Build Repository]
            DR[Draft Repository]
            CR[Campaign Repository]
        end
    end

    DB[(SQLite Database)]

    Client --> API
    API --> BS
    API --> LS

    BS --> BR
    BS --> Worker

    Worker --> EX
    EX --> FIX
    Worker --> PS

    PS --> VS
    PS --> BUD
    PS --> GC

    Worker --> DR

    LS --> VS
    LS --> DR
    LS --> CR

    BR --> DB
    DR --> DB
    CR --> DB
```

---

## 3. Data Model

The application will initially use three primary entities: Build, Draft, and Campaign.

### 3.1 Brand Profile

The brand profile is provided through the existing fixture.

It contains:

- Brand ID and name.
- Timezone.
- Enabled campaign types.
- Locations and opening hours.
- Products and their values.
- Monthly cash budget.
- Monthly goals.
- Default creator payments.
- Default turnaround days.
- Completion rate.
- Existing monthly commitments.

The profile will be treated as the source of defaults and existing brand configuration.

### 3.2 Build

A Build represents one request to generate campaign drafts from a brand brief.

| Field | Description |
|---|---|
| id | Unique build identifier |
| brandId | Brand associated with the build |
| brief | Original natural-language brief |
| status | processing, completed, or failed |
| idempotencyKey | Identifies a retried request |
| error | Failure details, if applicable |
| createdAt | Build creation time |
| updatedAt | Last update time |

### 3.3 Draft

A Draft represents a proposed campaign generated from the brief.

| Field | Description |
|---|---|
| id | Unique draft identifier |
| buildId | Parent build |
| campaignType | in_store or ship_to_home |
| creatorType | influencer or ugc |
| spots | Maximum creators allowed |
| payPerCreator | Payment per creator |
| deliverables | Requested content deliverables |
| location | Selected brand location, where applicable |
| product | Selected product, where applicable |
| turnaroundDays | Creator delivery period |
| campaignMonth | Campaign month |
| creativeGuidelines | Brand creative instructions |
| event | Tasting-night event details |
| cta | Exact requested call to action |
| provenance | Source of each field |
| assumptions | Values proposed by the service |
| validation | Validation results |
| budget | Budget calculations |
| goalContribution | Expected goal contribution |
| approvalStatus | Draft approval state |

### 3.4 Campaign

A Campaign represents a successfully launched draft.

| Field | Description |
|---|---|
| id | Unique campaign identifier |
| draftId | Original approved draft |
| buildId | Parent build |
| campaignData | Launched campaign values |
| launchedAt | Launch timestamp |

The draft ID will have a uniqueness constraint in the campaign table to prevent multiple campaigns from being created from the same draft.

---

## 4. Build Flow

A build request can take several seconds because extraction may take between 5 and 20 seconds.

However, the assignment requires every API request to receive a response within 2 seconds.

For this reason, extraction and draft generation will run in the background.

### Build Sequence

```mermaid
sequenceDiagram
    participant Client
    participant API
    participant BuildService
    participant Worker
    participant Extractor
    participant Planner
    participant Database

    Client->>API: POST /builds
    API->>BuildService: Create build
    BuildService->>Database: Save build (processing)
    BuildService-->>API: Build ID
    API-->>Client: 202 Accepted

    Worker->>Database: Fetch pending build
    Worker->>Extractor: Extract brief
    Extractor-->>Worker: Structured extraction

    Worker->>Planner: Generate drafts
    Planner->>Planner: Validate drafts
    Planner->>Planner: Calculate budget
    Planner->>Planner: Calculate goals

    alt Successful build
        Planner-->>Worker: Complete draft set
        Worker->>Database: Save drafts and mark completed
    else Failed extraction or processing
        Worker->>Database: Mark build failed
    end
```

### Build Processing Steps

1. The client submits the brand ID and campaign brief.
2. The API creates a build with a processing status.
3. The API returns HTTP 202 with the build ID.
4. The background worker picks up the build.
5. The extractor converts the brief into structured data.
6. The planner combines the extraction output with the brand profile.
7. The validator checks the generated drafts.
8. The budget calculator calculates financial values.
9. The goal calculator calculates expected goal contributions.
10. The completed drafts are saved, and the build is marked completed.

If processing fails, the build is marked failed and no partial drafts should remain.

### Handling Slow Extraction

The API will not wait for extraction to finish.

The client can retrieve the build status using:

`GET /builds/:buildId`

This allows the client to check whether processing is still running, completed, or failed.

### Handling Failed Extraction

The fixture extractor will support simulated failures.

If extraction fails:

- The build will be marked as failed.
- The failure reason will be recorded.
- No drafts will be saved.
- The client can submit a new build request.

### Handling Retried Requests

The API will support an idempotency key for build creation.

If a client retries a request with the same idempotency key, the existing build will be returned instead of creating another build.

This prevents duplicate builds and duplicate drafts.

---

## 5. Draft Generation and Business Rules

The Planner is responsible for creating campaign drafts from the extracted information and brand profile.

The extractor output will not be treated as automatically correct. It will be interpreted using the brand profile and domain rules.

### 5.1 Campaign Types

**In-store campaign**

- Requires at least one valid brand location with opening hours.
- Creator payment must be at least $30, including cash and store credit.
- Creators visit the selected location.

**Ship-to-home campaign**

- Requires a product name.
- Requires a product value.
- The brand ships the product to creators.

### 5.2 Creator Types

**Influencer**

- Posts content on their own social accounts.
- Deliverables are counts of Reels, Stories, or TikToks.

**UGC**

- Creates video files that the brand uses in advertisements.
- Deliverables are expressed as videos per creator.

### 5.3 Spots

Spots represent the maximum number of creators who can accept a campaign.

The brief says "a few creators" and "some creators" without specifying exact numbers.

For the initial proposal, the service will use one spot per campaign as a provisional default.

This value must:

- Be marked as an assumption.
- Include an explanation that the brief did not specify an exact number.
- Be editable by the brand owner.
- Be confirmed before approval and launch.

### 5.4 Turnaround

Turnaround represents the number of days a creator has to deliver.

The permitted range is 3 to 21 days.

The profile defaults will be used when the brief does not specify a value.

### 5.5 Provenance

Every draft field should identify where its value came from.

Possible sources include:

- Brand brief.
- Brand profile.
- Service default.
- Service assumption.

This ensures that values explicitly provided by the brand are not silently replaced by profile defaults.

---

## 6. Budget Calculation

The Budget Calculator will calculate financial values separately for each draft and for the complete build.

### Required Calculations

**Maximum reserved**

`Pay per creator × Spots`

**Expected completions**

`Spots × Completion rate`

**Expected spend**

`Pay per creator × Expected completions`

**Available monthly budget**

`Monthly cash budget - Existing monthly commitments`

**Budget remaining**

`Available monthly budget - Maximum reserved`

### Northside Noodle Example

The brand profile provides:

- Monthly cash budget: $2,000
- December commitments: $1,300

Therefore:

`$2,000 - $1,300 = $700`

The available December budget is $700.

If the provisional plan contains one influencer spot and one UGC spot:

- Influencer payment: $60
- UGC payment: $45
- Total maximum reserved: $105
- Completion rate: 0.5
- Expected spend: $52.50

The system must show these values clearly.

The $1,500 mentioned in the brief must also be preserved as the brand's stated campaign budget. It must not silently replace the profile's available monthly budget.

If the proposed plan exceeds the available budget, the service must:

- Report the budget conflict.
- Show the calculated amounts.
- Offer at least two alternatives.
- Wait for the brand's decision rather than silently reducing spots or exceeding the budget.

---

## 7. Goal Calculation

The Goal Calculator determines how each draft contributes to the brand's monthly goals.

The profile defines:

- adVideos: 12
- storeVisits: 3

### Goal Rules

**adVideos**

Only videos delivered by UGC creators count toward this goal.

Influencer Reels do not count as adVideos.

**storeVisits**

Counts completed store visits, regardless of creator type.

Shipped campaigns never count toward storeVisits.

Store visits never count as adVideos.

### Expected Contribution

The expected number of completed creators is:

`Spots × Completion rate`

For UGC campaigns:

`Expected completed creators × Videos per creator`

For store visits:

`Expected completed creators × Applicable store visits per completed creator`

The service will show the expected contribution for each draft and the combined build.

---

## 8. Validation

The Validator will be a shared component.

The same validation rules must be used:

- During initial draft creation.
- During preview.
- During launch.

This prevents a draft from passing one validation stage and failing another because different rules were used.

### Validation Rules

| Rule | Validation |
|---|---|
| Campaign type | Must be enabled in the brand profile |
| In-store location | Must have valid opening hours |
| In-store payment | Must be at least $30 |
| Ship-to-home product | Product name and value required |
| Spots | Must be at least 1 |
| Turnaround | Must be between 3 and 21 days |
| Posting dates | Must fall within campaign dates |
| Budget | Must not exceed available budget without explicit resolution |

Validation errors will be returned with clear reasons.

The service will not silently correct invalid values.

---

## 9. Preview and Launch Flow

Before launching, the client must be able to preview the draft.

The preview operation will run the same validation rules used during build generation.

The launch operation will:

1. Retrieve the approved draft.
2. Validate it again.
3. Check that the draft still matches the approved values.
4. Check whether a campaign has already been created from that draft.
5. Create exactly one campaign.
6. Return the created campaign.

### Launch Sequence

```mermaid
sequenceDiagram
    participant Client
    participant API
    participant LaunchService
    participant Validator
    participant Database

    Client->>API: POST /drafts/:id/launch
    API->>LaunchService: Launch draft
    LaunchService->>Database: Retrieve draft
    LaunchService->>Validator: Validate draft
    Validator-->>LaunchService: Validation result

    alt Valid and not previously launched
        LaunchService->>Database: Create campaign
        Database-->>LaunchService: Campaign created
        LaunchService-->>API: Campaign details
        API-->>Client: 201 Created
    else Already launched
        LaunchService->>Database: Find existing campaign
        Database-->>LaunchService: Existing campaign
        LaunchService-->>API: Existing campaign
        API-->>Client: Existing campaign response
    else Invalid or changed draft
        LaunchService-->>API: Launch rejected
        API-->>Client: Error with reason
    end
```

A unique constraint on the draft ID in the campaign table will prevent duplicate campaigns.

The launch operation and campaign creation will use a database transaction to avoid partial writes.

---

## 10. API Design

The initial API will expose the following endpoints.

| Method | Endpoint | Purpose |
|---|---|---|
| POST | /builds | Submit a new campaign brief |
| GET | /builds/:id | Retrieve build status |
| GET | /builds/:id/drafts | Retrieve drafts belonging to a build |
| GET | /drafts/:id | Retrieve an individual draft |
| POST | /drafts/:id/preview | Validate and preview a draft |
| POST | /drafts/:id/approve | Approve a draft |
| POST | /drafts/:id/launch | Launch an approved draft |
| GET | /campaigns/:id | Retrieve a launched campaign |

The API will use appropriate HTTP status codes, including:

- 202 Accepted for asynchronous build requests.
- 200 OK for successful reads and previews.
- 201 Created for newly created campaigns.
- 400 Bad Request for invalid input.
- 404 Not Found for missing resources.
- 409 Conflict for conflicting operations.

---

## 11. Design Decisions

### Decision 1: Modular Monolith

**Decision:** Use a modular monolith instead of microservices.

**Alternatives:** Microservices or separate applications for each component.

**Reason:** The assignment is time-boxed and requires a local application. A modular monolith provides clear separation of responsibilities without unnecessary infrastructure.

### Decision 2: Fixture-Based Extractor

**Decision:** Use a fixture-based extractor behind an interface.

**Alternatives:** Integrate a real LLM immediately.

**Reason:** The assignment does not require a real model. A fixture-based implementation is predictable, testable, and does not require API keys. The interface allows a real extractor to be added later.

### Decision 3: Background Processing

**Decision:** Use a background worker for build processing.

**Alternatives:** Run extraction directly inside the HTTP request.

**Reason:** Extraction can take 5–20 seconds, while the API must respond within 2 seconds. Background processing avoids blocking the request.

### Decision 4: SQLite Persistence

**Decision:** Use SQLite for local persistence.

**Alternatives:** In-memory storage or a separately hosted database.

**Reason:** SQLite provides persistent local storage without requiring external infrastructure. It also supports transactions and uniqueness constraints needed for safe operations.

### Decision 5: Explicit Assumptions and Provenance

**Decision:** Store the source and assumption status of draft values.

**Alternatives:** Store only the final resolved values.

**Reason:** The assignment requires preserving brand-provided values and making assumptions visible. Provenance makes it possible to explain where each value came from and prevents silent substitution.

---

## 12. Breaking Cases and Failure Handling

The following cases will guide implementation and testing.

| Priority | Breaking case | Planned handling | Status |
|---|---|---|---|
| Critical | Extraction takes longer than 2 seconds | Background processing | Planned |
| Critical | Extraction fails | Mark build failed; save no partial drafts | Planned |
| Critical | Client retries the same build request | Idempotency key | Planned |
| Critical | Client launches the same draft twice | Unique draft ID on campaign | Planned |
| Critical | Two launch requests arrive simultaneously | Database transaction and uniqueness constraint | Planned |
| High | Creator spots are missing | Propose one spot and mark it as an assumption | Planned |
| High | Draft contains fewer than one spot | Reject during validation | Planned |
| High | Campaign exceeds available budget | Report conflict and provide alternatives | Planned |
| High | Posting date is outside campaign dates | Reject during validation | Planned |
| High | Ship-to-home product information is missing | Reject during validation | Planned |
| High | In-store payment is below $30 | Reject during validation | Planned |
| High | Draft changes after approval | Reject launch if approved values no longer match | Planned |
| Medium | Invalid campaign type | Reject using brand profile rules | Planned |
| Medium | Invalid turnaround period | Reject values outside 3–21 days | Planned |
| Medium | A location has no opening hours | Reject it as an eligible in-store location | Planned |

The status column will be updated as cases are implemented and tested.

---

## 13. Scaling Considerations

The initial solution will be designed for a single brand and a local SQLite database.

If the service needs to support 100 times more brands, the following changes may be considered:

- Move from SQLite to PostgreSQL.
- Add brand-level data isolation and stronger database constraints.
- Run multiple worker instances.
- Introduce a durable job queue.
- Add database indexes for frequently queried fields.
- Add monitoring, logging, and retry policies.
- Introduce rate limiting and request-level controls.

If a second service needs to write to the same data, database transactions, uniqueness constraints, and optimistic concurrency controls would become more important.

The launch operation would need to remain safe even when multiple services attempt to launch the same draft concurrently.

These changes are not required for the initial implementation but provide a direction for future growth.

---

## 14. Known Limitations and Future Improvements

The initial implementation will prioritize the requirements of the assignment.

Potential future improvements include:

- A real LLM-based extractor.
- More sophisticated interpretation of ambiguous briefs.
- A durable background job queue.
- Stronger concurrency controls for multiple application instances.
- More detailed audit history for draft changes and approvals.
- Support for multiple brands and users.

The initial implementation will remain local, use the supplied fixtures, and avoid external dependencies.