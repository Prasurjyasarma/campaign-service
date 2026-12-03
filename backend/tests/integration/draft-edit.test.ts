import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { FixtureExtractor } from '../../src/extractors/fixture.extractor.js';
import { DEFAULT_NORTHSIDE_PROFILE } from '../../src/repositories/profile.repository.js';
import { validateDraft } from '../../src/validators/campaign.validator.js';
import type { CampaignDraft } from '../../src/models/campaign.types.js';

function makeValidDraft(overrides: Partial<CampaignDraft> = {}): CampaignDraft {
  return {
    id: 'draft-1',
    buildId: 'build-1',
    brandId: 'northside-noodle',
    title: 'Test Campaign',
    campaignType: 'in_store',
    creatorType: 'ugc',
    locationId: 'loc_wicker',
    locationName: 'Wicker Park',
    openingHours: DEFAULT_NORTHSIDE_PROFILE.locations[0].openingHours,
    productId: null,
    productName: null,
    productValue: null,
    spots: 4,
    deliverables: '1 Reel',
    videosPerCreator: 1,
    payPerCreator: 60,
    storeCreditPerCreator: 0,
    turnaroundDays: 7,
    campaignMonth: '2026-12',
    campaignStartDate: '2026-12-01',
    campaignEndDate: '2026-12-05',
    postingDates: [],
    creativeGuidelines: [],
    cta: 'Visit us!',
    provenance: [],
    assumptions: [],
    validationResults: { valid: true, errors: [], warnings: [] },
    budgetCalculation: {
      monthlyCashBudget: 2000,
      existingCommitments: 1300,
      launchedCommitments: 0,
      availableMonthlyBudget: 700,
      maxReserved: 240,
      expectedSpend: 192,
      remainingBudget: 460,
      hasConflict: false,
      conflictReason: null,
      options: [],
    },
    goalContribution: {
      adVideos: 3.2,
      storeVisits: 3.2,
      monthlyTargets: { adVideos: 12, storeVisits: 3 },
    },
    status: 'draft',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('6-spot validation rule', () => {
  it('allows up to 6 spots', () => {
    const result = validateDraft(makeValidDraft({ spots: 6 }), DEFAULT_NORTHSIDE_PROFILE);
    expect(result.errors.some((e) => e.code === 'MAX_SPOTS_EXCEEDED')).toBe(false);
  });

  it('flags MAX_SPOTS_EXCEEDED when spots > 6 without clamping', () => {
    const draft = makeValidDraft({ spots: 8 });
    const result = validateDraft(draft, DEFAULT_NORTHSIDE_PROFILE);
    expect(draft.spots).toBe(8);
    expect(result.valid).toBe(false);
    expect(result.errors).toContainEqual(
      expect.objectContaining({
        code: 'MAX_SPOTS_EXCEEDED',
        field: 'spots',
        severity: 'error',
      }),
    );
  });

  it('blocks approval with CTA_CLOSED_PERIOD_CONFLICT error when in_store CTA mentions a date in a closedPeriod', () => {
    const draft = makeValidDraft({
      cta: 'Come taste it with us on December 12th!',
    });
    const result = validateDraft(draft, DEFAULT_NORTHSIDE_PROFILE);
    expect(result.valid).toBe(false);
    expect(result.errors).toContainEqual(
      expect.objectContaining({
        code: 'CTA_CLOSED_PERIOD_CONFLICT',
        field: 'cta',
        severity: 'error',
      }),
    );
  });

  it('flags POSTING_DATE_LOCATION_CLOSED and CTA_LOCATION_CLOSED on closed days of the week', () => {
    // 2026-12-06 is a Sunday (Wicker Park sun: [])
    const draft = makeValidDraft({
      campaignEndDate: '2026-12-07',
      postingDates: ['2026-12-06'],
      cta: 'Join us on December 6th!',
    });
    const result = validateDraft(draft, DEFAULT_NORTHSIDE_PROFILE);
    expect(result.valid).toBe(false);
    expect(result.errors).toContainEqual(
      expect.objectContaining({
        code: 'POSTING_DATE_LOCATION_CLOSED',
        field: 'postingDates',
        severity: 'error',
      }),
    );
    expect(result.errors).toContainEqual(
      expect.objectContaining({
        code: 'CTA_LOCATION_CLOSED',
        field: 'cta',
        severity: 'error',
      }),
    );
  });
});

describe('PATCH /api/drafts/:id', () => {
  it('edits draft fields, records brand_edit provenance, recalculates budget/goals/validation', async () => {
    const app = createApp({ dbPath: ':memory:', extractor: new FixtureExtractor() });
    const buildRes = await request(app)
      .post('/api/builds')
      .send({
        brandId: 'northside-noodle',
        brief: 'We want 3 UGC creators to visit Wicker Park in December 2026.',
      });
    expect(buildRes.status).toBe(202);
    const buildId = buildRes.body.build.id;

    // Wait briefly for async worker
    await new Promise((r) => setTimeout(r, 50));
    const draftsRes = await request(app).get(`/api/builds/${buildId}/drafts`);
    expect(draftsRes.status).toBe(200);
    const draftId = draftsRes.body.drafts[0].id;

    const patchRes = await request(app)
      .patch(`/api/drafts/${draftId}`)
      .send({ spots: 8, payPerCreator: 50 });

    expect(patchRes.status).toBe(200);
    const edited = patchRes.body.draft;
    expect(edited.spots).toBe(8);
    expect(edited.payPerCreator).toBe(50);
    expect(edited.budgetCalculation.maxReserved).toBe(400);
    expect(edited.provenance).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'spots', source: 'brand_edit' }),
        expect.objectContaining({ field: 'payPerCreator', source: 'brand_edit' }),
      ]),
    );
    expect(edited.validationResults.valid).toBe(false);
    expect(edited.validationResults.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'MAX_SPOTS_EXCEEDED', field: 'spots' }),
      ]),
    );
  });
});
