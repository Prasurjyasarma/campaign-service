import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import type { Clock } from '../../src/models/campaign.types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const sampleBrief = fs.readFileSync(
  path.resolve(__dirname, '../../fixtures/brief.txt'),
  'utf-8',
);

const fixedClock: Clock = { now: () => new Date('2026-12-02T12:00:00Z') };

async function waitForBuildCompletion(app: ReturnType<typeof createApp>, buildId: string) {
  for (let i = 0; i < 40; i++) {
    const res = await request(app).get(`/api/builds/${buildId}`);
    if (res.body.build.status !== 'processing') {
      return res.body.build;
    }
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error('Build did not finish in time');
}

describe('Campaign Service API Integration Tests', () => {
  it('completes a successful build and returns 2 drafts', async () => {
    const app = createApp({ dbPath: ':memory:', clock: fixedClock });

    const createRes = await request(app)
      .post('/api/builds')
      .send({ brandId: 'northside-noodle', brief: sampleBrief });

    expect(createRes.status).toBe(202);
    expect(createRes.body.build.status).toBe('processing');

    const build = await waitForBuildCompletion(app, createRes.body.build.id);
    expect(build.status).toBe('completed');

    const draftsRes = await request(app).get(`/api/builds/${build.id}/drafts`);
    expect(draftsRes.status).toBe(200);
    expect(draftsRes.body.drafts).toHaveLength(2);
  });

  it('responds immediately (<2s) for slow extraction', async () => {
    const app = createApp({ dbPath: ':memory:', clock: fixedClock });
    const start = Date.now();

    const createRes = await request(app)
      .post('/api/builds')
      .send({
        brandId: 'northside-noodle',
        brief: sampleBrief,
        extractionOptions: { mode: 'slow', delayMs: 200 },
      });

    const elapsed = Date.now() - start;
    expect(createRes.status).toBe(202);
    expect(elapsed).toBeLessThan(2000);
    expect(createRes.body.build.status).toBe('processing');

    const build = await waitForBuildCompletion(app, createRes.body.build.id);
    expect(build.status).toBe('completed');
  });

  it('marks build failed and leaves no partial drafts on extraction failure', async () => {
    const app = createApp({ dbPath: ':memory:', clock: fixedClock });

    const createRes = await request(app)
      .post('/api/builds')
      .send({
        brandId: 'northside-noodle',
        brief: sampleBrief,
        extractionOptions: { mode: 'fail' },
      });

    expect(createRes.status).toBe(202);
    const build = await waitForBuildCompletion(app, createRes.body.build.id);
    expect(build.status).toBe('failed');
    expect(build.error).toContain('Simulated extraction failure');

    const draftsRes = await request(app).get(`/api/builds/${build.id}/drafts`);
    expect(draftsRes.status).toBe(200);
    expect(draftsRes.body.drafts).toHaveLength(0);
  });

  it('deduplicates retried build requests with the same Idempotency-Key', async () => {
    const app = createApp({ dbPath: ':memory:', clock: fixedClock });

    const first = await request(app)
      .post('/api/builds')
      .set('Idempotency-Key', 'retry-key-1')
      .send({ brandId: 'northside-noodle', brief: sampleBrief });

    const second = await request(app)
      .post('/api/builds')
      .set('Idempotency-Key', 'retry-key-1')
      .send({ brandId: 'northside-noodle', brief: sampleBrief });

    expect(first.status).toBe(202);
    expect(second.status).toBe(200);
    expect(second.body.deduplicated).toBe(true);
    expect(second.body.build.id).toBe(first.body.build.id);
  });

  it('rejects invalid draft (0 spots) and budget conflict on preview/launch', async () => {
    const app = createApp({ dbPath: ':memory:', clock: fixedClock });
    const createRes = await request(app)
      .post('/api/builds')
      .send({ brandId: 'northside-noodle', brief: sampleBrief });
    const build = await waitForBuildCompletion(app, createRes.body.build.id);
    const draftsRes = await request(app).get(`/api/builds/${build.id}/drafts`);
    const draftId = draftsRes.body.drafts[0].id;

    // Invalid: 0 spots
    const invalidPreview = await request(app)
      .post(`/api/drafts/${draftId}/preview`)
      .send({ spots: 0 });
    expect(invalidPreview.status).toBe(200);
    expect(invalidPreview.body.validation.valid).toBe(false);

    const invalidLaunch = await request(app).post(`/api/drafts/${draftId}/launch`).send({});
    expect(invalidLaunch.status).toBe(422);

    // Budget conflict: 20 spots * $60 = $1,200 > $700 available
    const conflictPreview = await request(app)
      .post(`/api/drafts/${draftId}/preview`)
      .send({ spots: 20 });
    expect(conflictPreview.status).toBe(200);
    expect(conflictPreview.body.draft.budgetCalculation.hasConflict).toBe(true);
    expect(conflictPreview.body.draft.budgetCalculation.options.length).toBeGreaterThanOrEqual(2);
    expect(conflictPreview.body.validation.valid).toBe(false);
  });

  it('supports idempotent repeated launch and refuses launch on draft mismatch', async () => {
    const app = createApp({ dbPath: ':memory:', clock: fixedClock });
    const createRes = await request(app)
      .post('/api/builds')
      .send({ brandId: 'northside-noodle', brief: sampleBrief });
    const build = await waitForBuildCompletion(app, createRes.body.build.id);
    const draftsRes = await request(app).get(`/api/builds/${build.id}/drafts`);
    const draftId = draftsRes.body.drafts[0].id;

    // Preview & approve with 2 spots
    const previewRes = await request(app)
      .post(`/api/drafts/${draftId}/preview`)
      .send({ spots: 2, confirmAssumptions: true, approve: true });
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.draft.status).toBe('approved');

    // Mismatch: expectedSpots = 5 instead of 2
    const mismatchRes = await request(app)
      .post(`/api/drafts/${draftId}/launch`)
      .send({ expectedSpots: 5 });
    expect(mismatchRes.status).toBe(409);

    // Valid launch
    const launch1 = await request(app)
      .post(`/api/drafts/${draftId}/launch`)
      .send({ expectedSpots: 2 });
    expect(launch1.status).toBe(201);
    expect(launch1.body.alreadyLaunched).toBe(false);

    // Repeated launch returns existing campaign
    const launch2 = await request(app)
      .post(`/api/drafts/${draftId}/launch`)
      .send({ expectedSpots: 2 });
    expect(launch2.status).toBe(200);
    expect(launch2.body.alreadyLaunched).toBe(true);
    expect(launch2.body.campaign.id).toBe(launch1.body.campaign.id);

    // Retrieve campaign
    const getCampaign = await request(app).get(`/api/campaigns/${launch1.body.campaign.id}`);
    expect(getCampaign.status).toBe(200);
    expect(getCampaign.body.campaign.draftId).toBe(draftId);
  });
});
