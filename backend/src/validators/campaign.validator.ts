import type {
  BrandProfile,
  CampaignDraft,
  ValidationIssue,
  ValidationResult,
} from '../models/campaign.types.js';
import { isDateWithinRange } from '../services/date.service.js';

export function validateDraft(
  draft: CampaignDraft,
  profile: BrandProfile,
): ValidationResult {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  // 1. Enabled campaign types
  if (!profile.enabledCampaignTypes.includes(draft.campaignType)) {
    errors.push({
      code: 'CAMPAIGN_TYPE_DISABLED',
      field: 'campaignType',
      message: `Campaign type "${draft.campaignType}" is not enabled for brand "${profile.brandName}".`,
      severity: 'error',
    });
  }

  // 2. Valid in-store locations and opening hours
  if (draft.campaignType === 'in_store') {
    const location = profile.locations.find(
      (loc) => loc.id === draft.locationId || loc.name === draft.locationName,
    );
    if (!location) {
      errors.push({
        code: 'INVALID_LOCATION',
        field: 'locationId',
        message: 'In-store campaign requires a valid brand location.',
        severity: 'error',
      });
    } else if (!location.openingHours || Object.keys(location.openingHours).length === 0) {
      errors.push({
        code: 'MISSING_OPENING_HOURS',
        field: 'locationId',
        message: `Location "${location.name}" is missing opening hours.`,
        severity: 'error',
      });
    }

    // 3. Minimum in-store creator payment (cash + store credit >= $30)
    const totalPay = draft.payPerCreator + draft.storeCreditPerCreator;
    if (totalPay < 30) {
      errors.push({
        code: 'MIN_IN_STORE_PAYMENT',
        field: 'payPerCreator',
        message: `In-store creator payment ($${totalPay}) must be at least $30 (cash + store credit).`,
        severity: 'error',
      });
    }
  }

  // 4. Required ship-to-home product details
  if (draft.campaignType === 'ship_to_home') {
    if (!draft.productName || draft.productValue === null || draft.productValue <= 0) {
      errors.push({
        code: 'MISSING_PRODUCT_DETAILS',
        field: 'productName',
        message: 'Ship-to-home campaign requires a valid product name and positive product value.',
        severity: 'error',
      });
    }
  }

  // 5. At least one spot
  if (!Number.isInteger(draft.spots) || draft.spots < 1) {
    errors.push({
      code: 'INVALID_SPOTS',
      field: 'spots',
      message: 'Campaign must have at least 1 creator spot.',
      severity: 'error',
    });
  }

  // 6. Turnaround between 3 and 21 days
  if (draft.turnaroundDays < 3 || draft.turnaroundDays > 21) {
    errors.push({
      code: 'INVALID_TURNAROUND',
      field: 'turnaroundDays',
      message: `Turnaround (${draft.turnaroundDays} days) must be between 3 and 21 days.`,
      severity: 'error',
    });
  }

  // 7. Posting dates within campaign dates
  for (const postingDate of draft.postingDates) {
    if (!isDateWithinRange(postingDate, draft.campaignStartDate, draft.campaignEndDate)) {
      errors.push({
        code: 'POSTING_DATE_OUT_OF_RANGE',
        field: 'postingDates',
        message: `Posting date "${postingDate}" falls outside campaign dates (${draft.campaignStartDate} to ${draft.campaignEndDate}).`,
        severity: 'error',
      });
    }
  }

  // 8. Budget conflicts
  if (draft.budgetCalculation.maxReserved > draft.budgetCalculation.availableMonthlyBudget) {
    errors.push({
      code: 'BUDGET_EXCEEDED',
      field: 'budgetCalculation',
      message:
        draft.budgetCalculation.conflictReason ??
        `Maximum reserved ($${draft.budgetCalculation.maxReserved}) exceeds available monthly budget ($${draft.budgetCalculation.availableMonthlyBudget}).`,
      severity: 'error',
    });
  } else if (draft.budgetCalculation.hasConflict && draft.budgetCalculation.conflictReason) {
    warnings.push({
      code: 'BRIEF_BUDGET_CONFLICT',
      field: 'budgetCalculation',
      message: draft.budgetCalculation.conflictReason,
      severity: 'warning',
    });
  }

  // 9. Maximum spots per campaign
  const maxSpots = profile.maxSpotsPerCampaign ?? 6;
  if (draft.spots > maxSpots) {
    errors.push({
      code: 'MAX_SPOTS_EXCEEDED',
      field: 'spots',
      message: `Campaign spots (${draft.spots}) cannot exceed the maximum of ${maxSpots} spots.`,
      severity: 'error',
    });
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}
