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

  // 10. CTA date mentioning a closed period for in_store drafts
  if (draft.campaignType === 'in_store' && draft.cta) {
    const location = profile.locations.find(
      (loc) => loc.id === draft.locationId || loc.name === draft.locationName,
    );
    const closedPeriods = location?.closedPeriods ?? [];
    if (closedPeriods.length > 0) {
      const ctaDates = extractDatesFromText(draft.cta, draft.campaignMonth);
      for (const ctaDate of ctaDates) {
        const hit = closedPeriods.find(
          (cp) => ctaDate >= cp.startDate && ctaDate <= cp.endDate,
        );
        if (hit) {
          errors.push({
            code: 'CTA_CLOSED_PERIOD_CONFLICT',
            field: 'cta',
            message: `CTA mentions "${ctaDate}", which falls within a closed period at ${location!.name} (${hit.startDate} to ${hit.endDate}${hit.reason ? `: ${hit.reason}` : ''}). Update the CTA via Edit Draft.`,
            severity: 'error',
          });
          break;
        }
      }
    }

    // 11. Closed-day validation against location openingHours (postingDates & CTA dates)
    if (location?.openingHours && Object.keys(location.openingHours).length > 0) {
      for (const postingDate of draft.postingDates) {
        if (isDayClosed(location.openingHours, postingDate)) {
          errors.push({
            code: 'POSTING_DATE_LOCATION_CLOSED',
            field: 'postingDates',
            message: `Posting date "${postingDate}" falls on a day when ${location.name} is closed.`,
            severity: 'error',
          });
        }
      }
      if (draft.cta) {
        for (const ctaDate of extractDatesFromText(draft.cta, draft.campaignMonth)) {
          if (isDayClosed(location.openingHours, ctaDate)) {
            errors.push({
              code: 'CTA_LOCATION_CLOSED',
              field: 'cta',
              message: `CTA mentions "${ctaDate}", which falls on a day when ${location.name} is closed.`,
              severity: 'error',
            });
            break;
          }
        }
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

const MONTH_MAP: Record<string, string> = {
  jan: '01', january: '01',
  feb: '02', february: '02',
  mar: '03', march: '03',
  apr: '04', april: '04',
  may: '05',
  jun: '06', june: '06',
  jul: '07', july: '07',
  aug: '08', august: '08',
  sep: '09', sept: '09', september: '09',
  oct: '10', october: '10',
  nov: '11', november: '11',
  dec: '12', december: '12',
};

function extractDatesFromText(text: string, campaignMonth: string): string[] {
  const results: string[] = [];
  const isoMatches = text.matchAll(/\b(\d{4}-\d{2}-\d{2})\b/g);
  for (const m of isoMatches) {
    results.push(m[1]);
  }
  const year = campaignMonth.slice(0, 4) || '2026';
  const monthDayRegex = /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?\b/gi;
  for (const m of text.matchAll(monthDayRegex)) {
    const mm = MONTH_MAP[m[1].toLowerCase()];
    const dd = m[2].padStart(2, '0');
    if (mm) {
      results.push(`${year}-${mm}-${dd}`);
    }
  }
  return results;
}

const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

function isDayClosed(openingHours: Record<string, string | string[]>, isoDate: string): boolean {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return false;
  const dayKey = DAY_KEYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  const entry = Object.entries(openingHours).find(([k]) => k.toLowerCase() === dayKey)?.[1];
  if (entry === undefined) return false;
  if (Array.isArray(entry)) return entry.length === 0;
  return entry.trim().toLowerCase() === 'closed';
}
