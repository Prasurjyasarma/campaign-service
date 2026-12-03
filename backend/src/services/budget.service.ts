import type {
  BrandProfile,
  BudgetCalculation,
  BudgetOption,
} from '../models/campaign.types.js';

export interface BudgetInput {
  payPerCreator: number;
  spots: number;
  campaignMonth: string;
  briefStatedBudget?: number;
  launchedCommitments?: number;
}

export function calculateDraftBudget(
  profile: BrandProfile,
  input: BudgetInput,
): BudgetCalculation {
  const rawCommitment = profile.existingCommitments[input.campaignMonth];
  const existingCommitments = rawCommitment !== undefined ? rawCommitment : null;
  const launchedCommitments = input.launchedCommitments ?? 0;
  const availableMonthlyBudget = Math.max(
    0,
    profile.monthlyCashBudget - ((existingCommitments ?? 0) + launchedCommitments),
  );

  const maxReserved = roundCurrency(input.payPerCreator * input.spots);
  const expectedCompletions = input.spots * profile.completionRate;
  const expectedSpend = roundCurrency(input.payPerCreator * expectedCompletions);

  const remainingBudgetAfterMaxReserved = roundCurrency(availableMonthlyBudget - maxReserved);
  const remainingBudgetAfterExpectedSpend = roundCurrency(availableMonthlyBudget - expectedSpend);

  const exceedsAvailable = maxReserved > availableMonthlyBudget;
  const briefConflict =
    input.briefStatedBudget !== undefined &&
    input.briefStatedBudget > availableMonthlyBudget;

  const hasConflict = exceedsAvailable || briefConflict;

  const reasons: string[] = [];
  if (exceedsAvailable) {
    reasons.push(
      `Maximum reserved ($${maxReserved}) exceeds available ${input.campaignMonth} budget ($${availableMonthlyBudget}).`,
    );
  }
  if (briefConflict) {
    reasons.push(
      `Brief states ~$${input.briefStatedBudget} budget, but only $${availableMonthlyBudget} remains in ${input.campaignMonth} ($${profile.monthlyCashBudget} monthly cash budget minus $${existingCommitments} existing commitments).`,
    );
  }

  const options: BudgetOption[] = [];
  if (hasConflict) {
    const maxAffordableSpots =
      input.payPerCreator > 0
        ? Math.floor(availableMonthlyBudget / input.payPerCreator)
        : 0;

    options.push({
      id: 'reduce-spots',
      description: `Reduce spots to fit within $${availableMonthlyBudget} available budget (up to ${maxAffordableSpots} spot(s) at $${input.payPerCreator}/creator).`,
      suggestedSpots: maxAffordableSpots,
      estimatedMaxReserved: roundCurrency(maxAffordableSpots * input.payPerCreator),
    });

    options.push({
      id: 'increase-budget-or-reallocate',
      description: `Increase ${input.campaignMonth} cash budget or reallocate $${existingCommitments} in existing commitments to cover the $${input.briefStatedBudget ?? maxReserved} plan.`,
    });
  }

  return {
    campaignMonth: input.campaignMonth,
    monthlyCashBudget: profile.monthlyCashBudget,
    existingCommitments,
    availableMonthlyBudget,
    briefStatedBudget: input.briefStatedBudget,
    maxReserved,
    expectedSpend,
    remainingBudgetAfterMaxReserved,
    remainingBudgetAfterExpectedSpend,
    hasConflict,
    conflictReason: reasons.length > 0 ? reasons.join(' ') : undefined,
    options,
  };
}

function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100;
}

import type { CampaignDraft, CombinedBuildSummary } from '../models/campaign.types.js';

export function calculateCombinedBuildSummary(
  drafts: CampaignDraft[],
): CombinedBuildSummary | null {
  if (drafts.length === 0) {
    return null;
  }

  const first = drafts[0].budgetCalculation;
  const totalMaxReserved = roundCurrency(
    drafts.reduce((sum, d) => sum + d.budgetCalculation.maxReserved, 0),
  );
  const totalExpectedSpend = roundCurrency(
    drafts.reduce((sum, d) => sum + d.budgetCalculation.expectedSpend, 0),
  );
  const remainingBudgetAfterMaxReserved = roundCurrency(
    first.availableMonthlyBudget - totalMaxReserved,
  );
  const remainingBudgetAfterExpectedSpend = roundCurrency(
    first.availableMonthlyBudget - totalExpectedSpend,
  );

  const exceedsAvailable = totalMaxReserved > first.availableMonthlyBudget;
  const briefConflict =
    first.briefStatedBudget !== undefined &&
    first.briefStatedBudget > first.availableMonthlyBudget;
  const hasConflict = exceedsAvailable || briefConflict;

  const reasons: string[] = [];
  if (exceedsAvailable) {
    reasons.push(
      `Combined maximum reserved ($${totalMaxReserved}) exceeds available ${first.campaignMonth} budget ($${first.availableMonthlyBudget}).`,
    );
  }
  if (briefConflict) {
    reasons.push(
      `Brief states ~$${first.briefStatedBudget} budget, but only $${first.availableMonthlyBudget} remains in ${first.campaignMonth}.`,
    );
  }

  const adVideos = Math.round(drafts.reduce((sum, d) => sum + d.goalContribution.adVideos, 0) * 100) / 100;
  const storeVisits = Math.round(drafts.reduce((sum, d) => sum + d.goalContribution.storeVisits, 0) * 100) / 100;

  return {
    campaignMonth: first.campaignMonth,
    availableMonthlyBudget: first.availableMonthlyBudget,
    briefStatedBudget: first.briefStatedBudget,
    totalMaxReserved,
    totalExpectedSpend,
    remainingBudgetAfterMaxReserved,
    remainingBudgetAfterExpectedSpend,
    hasConflict,
    conflictReason: reasons.length > 0 ? reasons.join(' ') : undefined,
    totalGoals: {
      adVideos,
      storeVisits,
      monthlyTargets: drafts[0].goalContribution.monthlyTargets,
    },
  };
}
