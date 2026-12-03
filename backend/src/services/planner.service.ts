import { v4 as uuidv4 } from 'uuid';
import type {
  AssumptionEntry,
  BrandProfile,
  CampaignDraft,
  Clock,
  ExtractionResult,
  ProvenanceEntry,
} from '../models/campaign.types.js';
import { systemClock } from '../models/campaign.types.js';
import { calculateDraftBudget } from './budget.service.js';
import { getCurrentMonthInTimezone, getMonthDateRange } from './date.service.js';
import { calculateGoalContribution } from './goal.service.js';
import { validateDraft } from '../validators/campaign.validator.js';

export function planCampaignDrafts(
  buildId: string,
  extraction: ExtractionResult,
  profile: BrandProfile,
  clock: Clock = systemClock,
): CampaignDraft[] {
  if (extraction.mechanisms.length === 0) {
    throw new Error(
      'Brief is irrelevant or lacks campaign details (no campaign type, creators, or deliverables found).',
    );
  }

  const nowIso = clock.now().toISOString();
  const campaignMonth =
    extraction.campaignMonth ?? getCurrentMonthInTimezone(profile.timezone, clock);
  const defaultRange = getMonthDateRange(campaignMonth);
  const startDate = extraction.campaignStartDate ?? defaultRange.startDate;
  const endDate = extraction.campaignEndDate ?? defaultRange.endDate;

  return extraction.mechanisms.map((mech) => {
    const provenance: ProvenanceEntry[] = [
      ...extraction.provenance,
      ...mech.provenance,
    ];
    const assumptions: AssumptionEntry[] = [];

    // Location resolution for in_store
    let locationId: string | null = null;
    let locationName: string | null = mech.locationName ?? null;
    let openingHours: Record<string, string | string[]> | null = null;
    if (mech.campaignType === 'in_store') {
      const matchedLoc = mech.locationName
        ? profile.locations.find(
            (l) => l.name.toLowerCase() === mech.locationName!.toLowerCase(),
          )
        : (profile.locations.find(
            (l) => l.openingHours && Object.keys(l.openingHours).length > 0,
          ) ?? profile.locations[0]);
      if (matchedLoc) {
        locationId = matchedLoc.id;
        locationName = matchedLoc.name;
        openingHours = matchedLoc.openingHours ?? null;
        if (!mech.locationName) {
          provenance.push({
            field: 'locationName',
            source: 'brand_profile',
            detail: `Defaulted to ${matchedLoc.name} (${matchedLoc.id})`,
          });
          assumptions.push({
            field: 'locationName',
            value: matchedLoc.name,
            reason: 'No location was mentioned in the brief; defaulted to primary brand location.',
            confirmed: false,
          });
        }
      }
    }

    // Product resolution for ship_to_home
    let productId: string | null = null;
    let productName: string | null = mech.productName ?? null;
    let productValue: number | null = null;
    if (mech.campaignType === 'ship_to_home') {
      const matchedProd = profile.products.find(
        (p) => p.name.toLowerCase() === (mech.productName ?? '').toLowerCase(),
      );
      if (matchedProd) {
        productId = matchedProd.id;
        productName = matchedProd.name;
        productValue = matchedProd.value;
        provenance.push({
          field: 'productValue',
          source: 'brand_profile',
          detail: `$${matchedProd.value} from brand profile`,
        });
      }
    }

    // Spots: never replace explicit count; if null/undefined, use provisional 1 spot assumption
    let spots: number;
    if (typeof mech.spots === 'number' && mech.spots >= 0) {
      spots = mech.spots;
    } else {
      spots = 1;
      assumptions.push({
        field: 'spots',
        value: 1,
        reason: `Brief used "${mech.spotsPhrase ?? 'unspecified'}" without an exact creator count. Using 1 spot as a provisional assumption; owner must confirm or edit before launch.`,
        confirmed: false,
      });
      provenance.push({
        field: 'spots',
        source: 'explicit_assumption',
        detail: 'Provisional default of 1 spot (brief did not specify exact count)',
      });
    }

    // Payment, turnaround, deliverables: brief overrides profile default
    const defaults = profile.defaults[mech.campaignType];
    const payPerCreator = mech.payPerCreator ?? defaults.payPerCreator;
    if (mech.payPerCreator === undefined) {
      provenance.push({
        field: 'payPerCreator',
        source: 'brand_profile',
        detail: `$${defaults.payPerCreator} per creator from profile default`,
      });
    }

    const turnaroundDays = mech.turnaroundDays ?? defaults.turnaroundDays;
    if (mech.turnaroundDays === undefined) {
      provenance.push({
        field: 'turnaroundDays',
        source: 'brand_profile',
        detail: `${defaults.turnaroundDays} days from profile default`,
      });
    }

    const videosPerCreator =
      mech.creatorType === 'ugc'
        ? (mech.videosPerCreator ?? profile.defaults.ship_to_home.videosPerCreator)
        : null;
    if (mech.creatorType === 'ugc' && mech.videosPerCreator === undefined) {
      provenance.push({
        field: 'videosPerCreator',
        source: 'brand_profile',
        detail: `${profile.defaults.ship_to_home.videosPerCreator} videos per creator from profile default`,
      });
    }

    const deliverables =
      mech.deliverable ??
      (mech.creatorType === 'ugc'
        ? `${videosPerCreator} videos per creator`
        : profile.defaults.in_store.deliverable);

    const postingDates =
      mech.postingDates ?? (extraction.eventDate ? [extraction.eventDate] : []);

    const budgetCalculation = calculateDraftBudget(profile, {
      payPerCreator,
      spots,
      campaignMonth,
      briefStatedBudget: extraction.briefBudget,
    });

    const goalContribution = calculateGoalContribution(profile, {
      campaignType: mech.campaignType,
      creatorType: mech.creatorType,
      spots,
      videosPerCreator,
    });

    const title =
      mech.campaignType === 'in_store'
        ? `In-Store Influencer (${locationName ?? 'TBD'})`
        : `Ship-to-Home UGC (${productName ?? 'TBD'})`;

    const draft: CampaignDraft = {
      id: uuidv4(),
      buildId,
      brandId: profile.brandId,
      title,
      campaignType: mech.campaignType,
      creatorType: mech.creatorType,
      locationId,
      locationName,
      openingHours,
      productId,
      productName,
      productValue,
      spots,
      deliverables,
      videosPerCreator,
      payPerCreator,
      storeCreditPerCreator: 0,
      turnaroundDays,
      campaignMonth,
      campaignStartDate: startDate,
      campaignEndDate: endDate,
      postingDates,
      creativeGuidelines: [...extraction.creativeGuidelines],
      cta: extraction.cta,
      provenance,
      assumptions,
      validationResults: { valid: true, errors: [], warnings: [] },
      budgetCalculation,
      goalContribution,
      status: 'draft',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    draft.validationResults = validateDraft(draft, profile);
    return draft;
  });
}
