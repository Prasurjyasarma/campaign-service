import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { BrandProfile, CampaignDraft, Clock, ExtractionResult } from '../../src/models/campaign.types.js';
import { getCurrentMonthInTimezone } from '../../src/services/date.service.js';
import { planCampaignDrafts } from '../../src/services/planner.service.js';
import { validateDraft } from '../../src/validators/campaign.validator.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const profile: BrandProfile = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../../fixtures/profile.json'), 'utf-8'),
);
const extraction: ExtractionResult = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../../fixtures/extraction.json'), 'utf-8'),
);

describe('Date & Timezone handling', () => {
  it('uses America/Chicago timezone with injectable clock across UTC month boundaries', () => {
    // 2026-12-01T02:00:00Z is 2026-11-30 20:00 in America/Chicago
    const boundaryClock: Clock = { now: () => new Date('2026-12-01T02:00:00Z') };
    expect(getCurrentMonthInTimezone('America/Chicago', boundaryClock)).toBe('2026-11');
  });
});

describe('CampaignValidator', () => {
  const fixedClock: Clock = { now: () => new Date('2026-12-02T12:00:00Z') };

  function makeValidInStoreDraft(): CampaignDraft {
    return planCampaignDrafts('b1', extraction, profile, fixedClock)[0];
  }

  it('rejects turnaround outside 3-21 days', () => {
    const draft = { ...makeValidInStoreDraft(), turnaroundDays: 2 };
    const result = validateDraft(draft, profile);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.code === 'INVALID_TURNAROUND')).toBe(true);
  });

  it('rejects in-store payment below $30', () => {
    const draft = { ...makeValidInStoreDraft(), payPerCreator: 20, storeCreditPerCreator: 5 };
    const result = validateDraft(draft, profile);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.code === 'MIN_IN_STORE_PAYMENT')).toBe(true);
  });

  it('rejects posting dates outside campaign dates', () => {
    const draft = { ...makeValidInStoreDraft(), postingDates: ['2027-01-05'] };
    const result = validateDraft(draft, profile);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.code === 'POSTING_DATE_OUT_OF_RANGE')).toBe(true);
  });

  it('rejects 0 spots', () => {
    const draft = { ...makeValidInStoreDraft(), spots: 0 };
    const result = validateDraft(draft, profile);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.code === 'INVALID_SPOTS')).toBe(true);
  });
});
