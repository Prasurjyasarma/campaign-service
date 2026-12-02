import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { BrandProfile } from '../../src/models/campaign.types.js';
import { calculateDraftBudget } from '../../src/services/budget.service.js';
import { calculateGoalContribution } from '../../src/services/goal.service.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const profile: BrandProfile = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../../fixtures/profile.json'), 'utf-8'),
);

describe('BudgetCalculator', () => {
  it('calculates max reserved, expected spend, and surfaces brief $1,500 vs $700 December conflict', () => {
    const budget = calculateDraftBudget(profile, {
      payPerCreator: 60,
      spots: 1,
      campaignMonth: '2026-12',
      briefStatedBudget: 1500,
    });

    expect(budget.availableMonthlyBudget).toBe(700);
    expect(budget.maxReserved).toBe(60);
    expect(budget.expectedSpend).toBe(30); // 60 * 1 * 0.5
    expect(budget.remainingBudgetAfterMaxReserved).toBe(640);
    expect(budget.briefStatedBudget).toBe(1500);
    expect(budget.hasConflict).toBe(true);
    expect(budget.options.length).toBeGreaterThanOrEqual(2);
  });

  it('detects hard budget conflict when maxReserved exceeds $700', () => {
    const budget = calculateDraftBudget(profile, {
      payPerCreator: 60,
      spots: 15, // $900 > $700
      campaignMonth: '2026-12',
    });

    expect(budget.maxReserved).toBe(900);
    expect(budget.hasConflict).toBe(true);
    expect(budget.remainingBudgetAfterMaxReserved).toBe(-200);
    expect(budget.options.length).toBeGreaterThanOrEqual(2);
  });
});

describe('GoalCalculator', () => {
  it('counts adVideos for UGC and never counts storeVisits for ship_to_home', () => {
    const goals = calculateGoalContribution(profile, {
      campaignType: 'ship_to_home',
      creatorType: 'ugc',
      spots: 4,
      videosPerCreator: 3,
    });

    expect(goals.adVideos).toBe(6); // 4 * 0.5 * 3
    expect(goals.storeVisits).toBe(0);
  });

  it('counts storeVisits for in_store and never counts store visits as adVideos', () => {
    const goals = calculateGoalContribution(profile, {
      campaignType: 'in_store',
      creatorType: 'influencer',
      spots: 4,
      videosPerCreator: null,
    });

    expect(goals.storeVisits).toBe(2); // 4 * 0.5
    expect(goals.adVideos).toBe(0);
  });
});
