import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { FixtureExtractor } from '../../src/extractors/fixture.extractor.js';
import { DEFAULT_NORTHSIDE_PROFILE } from '../../src/repositories/profile.repository.js';

describe('Day 2: Profile replace & Build rebuild', () => {
  it('PUT /api/profiles/:brandId replaces the brand profile', async () => {
    const app = createApp({ dbPath: ':memory:', extractor: new FixtureExtractor() });
    const updatedProfile = {
      ...DEFAULT_NORTHSIDE_PROFILE,
      monthlyCashBudget: 3000,
      defaults: {
        ...DEFAULT_NORTHSIDE_PROFILE.defaults,
        in_store: {
          ...DEFAULT_NORTHSIDE_PROFILE.defaults.in_store,
          payPerCreator: 75,
        },
      },
    };

    const res = await request(app)
      .put('/api/profiles/northside-noodle')
      .send(updatedProfile);

    expect(res.status).toBe(200);
    expect(res.body.monthlyCashBudget).toBe(3000);
    expect(res.body.defaults.in_store.payPerCreator).toBe(75);

    const getRes = await request(app).get('/api/profiles/northside-noodle');
    expect(getRes.status).toBe(200);
    expect(getRes.body.monthlyCashBudget).toBe(3000);
  });

  it('Full Day 2 scenario: build -> edit store-visit draft to 5 spots -> update profile -> rebuild -> verify change report', async () => {
    const app = createApp({ dbPath: ':memory:', extractor: new FixtureExtractor() });

    // 1. Build
    const buildRes = await request(app)
      .post('/api/builds')
      .send({
        brandId: 'northside-noodle',
        brief: 'We want 3 UGC creators to visit Wicker Park in December 2026.',
      });
    expect(buildRes.status).toBe(202);
    const buildId = buildRes.body.build.id;

    await new Promise((r) => setTimeout(r, 50));
    const draftsRes = await request(app).get(`/api/builds/${buildId}/drafts`);
    expect(draftsRes.status).toBe(200);
    const inStoreDraft = draftsRes.body.drafts.find(
      (d: { campaignType: string }) => d.campaignType === 'in_store',
    );
    expect(inStoreDraft).toBeDefined();

    // 2. Edit store-visit draft to 5 spots
    const editRes = await request(app)
      .patch(`/api/drafts/${inStoreDraft.id}`)
      .send({ spots: 5 });
    expect(editRes.status).toBe(200);
    expect(editRes.body.draft.spots).toBe(5);

    // 3. Update profile (increase in_store payPerCreator to 75, commitments to 1500)
    const updatedProfile = {
      ...DEFAULT_NORTHSIDE_PROFILE,
      existingCommitments: {
        ...DEFAULT_NORTHSIDE_PROFILE.existingCommitments,
        '2026-12': 1500,
      },
      defaults: {
        ...DEFAULT_NORTHSIDE_PROFILE.defaults,
        in_store: {
          ...DEFAULT_NORTHSIDE_PROFILE.defaults.in_store,
          payPerCreator: 75,
        },
      },
    };
    const putRes = await request(app)
      .put('/api/profiles/northside-noodle')
      .send(updatedProfile);
    expect(putRes.status).toBe(200);

    // 4. Rebuild
    const rebuildRes = await request(app).post(`/api/builds/${buildId}/rebuild`);
    expect(rebuildRes.status).toBe(200);

    const report = rebuildRes.body;
    const rebuiltInStore = report.drafts.find(
      (d: { id: string }) => d.id === inStoreDraft.id,
    );
    // Brand-edited spots (5) must be preserved
    expect(rebuiltInStore.spots).toBe(5);
    // Profile-derived payPerCreator must be recomputed to 75
    expect(rebuiltInStore.payPerCreator).toBe(75);
    expect(rebuiltInStore.budgetCalculation.maxReserved).toBe(375);

    const draftReport = report.draftReports.find(
      (r: { draftId: string }) => r.draftId === inStoreDraft.id,
    );
    expect(draftReport.changedFields).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          field: 'payPerCreator',
          oldValue: 60,
          newValue: 75,
        }),
      ]),
    );
    expect(draftReport.effects.budgetDelta.maxReserved).toBe(75);
  });

  it('preserves brand-set spots > 6 on rebuild and reports MAX_SPOTS_EXCEEDED as a blocker', async () => {
    const app = createApp({ dbPath: ':memory:', extractor: new FixtureExtractor() });

    const buildRes = await request(app)
      .post('/api/builds')
      .send({
        brandId: 'northside-noodle',
        brief: 'We want 3 UGC creators to visit Wicker Park in December 2026.',
      });
    expect(buildRes.status).toBe(202);
    const buildId = buildRes.body.build.id;

    await new Promise((r) => setTimeout(r, 50));
    const draftsRes = await request(app).get(`/api/builds/${buildId}/drafts`);
    const draftId = draftsRes.body.drafts[0].id;

    // Brand edits spots to 8 (exceeds default maxSpotsPerCampaign = 6)
    const editRes = await request(app)
      .patch(`/api/drafts/${draftId}`)
      .send({ spots: 8 });
    expect(editRes.status).toBe(200);
    expect(editRes.body.draft.spots).toBe(8);

    // Rebuild: spots must remain 8 (never silently clamped) and MAX_SPOTS_EXCEEDED must be reported in blockers
    const rebuildRes = await request(app).post(`/api/builds/${buildId}/rebuild`);
    expect(rebuildRes.status).toBe(200);

    const rebuilt = rebuildRes.body.drafts.find((d: { id: string }) => d.id === draftId);
    expect(rebuilt.spots).toBe(8);
    expect(rebuilt.validationResults.valid).toBe(false);
    expect(rebuildRes.body.blockers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          draftId,
          code: 'MAX_SPOTS_EXCEEDED',
          field: 'spots',
        }),
      ]),
    );
  });
});
