import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { BrandProfile, Clock, ExtractionResult } from '../../src/models/campaign.types.js';
import { planCampaignDrafts } from '../../src/services/planner.service.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const profile: BrandProfile = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../../fixtures/profile.json'), 'utf-8'),
);
const extraction: ExtractionResult = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../../fixtures/extraction.json'), 'utf-8'),
);
const fixedClock: Clock = { now: () => new Date('2026-12-02T12:00:00Z') };

describe('CampaignPlanner', () => {
  it('generates two drafts with correct defaults, creative instructions, CTA, provenance, and 1-spot assumption', () => {
    const drafts = planCampaignDrafts('build-1', extraction, profile, fixedClock);
    expect(drafts).toHaveLength(2);

    const [inStore, shipToHome] = drafts;

    // Campaign A: In-store influencer
    expect(inStore.campaignType).toBe('in_store');
    expect(inStore.creatorType).toBe('influencer');
    expect(inStore.locationName).toBe('Wicker Park');
    expect(inStore.deliverables).toBe('1 Reel');
    expect(inStore.payPerCreator).toBe(60);
    expect(inStore.turnaroundDays).toBe(7);
    expect(inStore.spots).toBe(1);
    expect(inStore.assumptions).toHaveLength(1);
    expect(inStore.assumptions[0].field).toBe('spots');
    expect(inStore.assumptions[0].confirmed).toBe(false);

    // Campaign B: Ship-to-home UGC
    expect(shipToHome.campaignType).toBe('ship_to_home');
    expect(shipToHome.creatorType).toBe('ugc');
    expect(shipToHome.productName).toBe('Chili Crunch Ramen Kit');
    expect(shipToHome.productValue).toBe(28);
    expect(shipToHome.videosPerCreator).toBe(3);
    expect(shipToHome.payPerCreator).toBe(45);
    expect(shipToHome.turnaroundDays).toBe(14);
    expect(shipToHome.spots).toBe(1);

    // Creative instructions & exact CTA preserved on both
    for (const draft of drafts) {
      expect(draft.creativeGuidelines).toEqual([
        'Show the steam and the crunch.',
        'Do not show competitor brands on screen.',
      ]);
      expect(draft.cta).toBe('Come taste it with us on December 12th!');
      expect(draft.provenance.length).toBeGreaterThan(0);
    }
  });

  it('never replaces explicit brief values with profile defaults', () => {
    const customExtraction: ExtractionResult = {
      ...extraction,
      mechanisms: [
        {
          ...extraction.mechanisms[0],
          spots: 4,
          payPerCreator: 85,
          turnaroundDays: 10,
        },
      ],
    };

    const [draft] = planCampaignDrafts('build-2', customExtraction, profile, fixedClock);
    expect(draft.spots).toBe(4);
    expect(draft.payPerCreator).toBe(85);
    expect(draft.turnaroundDays).toBe(10);
    expect(draft.assumptions).toHaveLength(0);
  });
});
