export type CampaignType = 'in_store' | 'ship_to_home';
export type CreatorType = 'influencer' | 'ugc';
export type BuildStatus = 'processing' | 'completed' | 'failed';
export type DraftStatus = 'draft' | 'approved' | 'launched';
export type ProvenanceSource =
  | 'brand_brief'
  | 'brand_edit'
  | 'brand_profile'
  | 'system_default'
  | 'explicit_assumption'
  | 'chromadb'
  | 'vector_knowledge'
  | 'fallback';

export interface Clock {
  now(): Date;
}

export const systemClock: Clock = {
  now: () => new Date(),
};

export interface ClosedPeriod {
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  reason?: string;
}

export interface BrandLocation {
  id: string;
  name: string;
  address?: string;
  openingHours: Record<string, string | string[]>;
  closedPeriods?: ClosedPeriod[];
}

export interface BrandProduct {
  id: string;
  name: string;
  value: number;
}

export interface BrandProfile {
  brandId: string;
  brandName: string;
  timezone: string;
  enabledCampaignTypes: CampaignType[];
  locations: BrandLocation[];
  products: BrandProduct[];
  monthlyCashBudget: number;
  existingCommitments: Record<string, number>; // e.g. { "2026-12": 1300 }
  monthlyGoals: {
    adVideos: number;
    storeVisits: number;
  };
  defaults: {
    in_store: {
      payPerCreator: number;
      turnaroundDays: number;
      deliverable: string;
    };
    ship_to_home: {
      payPerCreator: number;
      turnaroundDays: number;
      videosPerCreator: number;
    };
  };
  completionRate: number;
  maxSpotsPerCampaign?: number;
}

export interface ProvenanceEntry {
  field: string;
  source: ProvenanceSource;
  detail: string;
}

export interface AssumptionEntry {
  field: string;
  value: unknown;
  reason: string;
  confirmed: boolean;
}

export interface ExtractedCampaignMechanism {
  campaignType: CampaignType;
  creatorType: CreatorType;
  locationName?: string;
  productName?: string;
  deliverable?: string;
  videosPerCreator?: number;
  spots?: number | null;
  spotsPhrase?: string;
  payPerCreator?: number;
  turnaroundDays?: number;
  postingDates?: string[];
  provenance: ProvenanceEntry[];
}

export interface ExtractionResult {
  brandName: string;
  campaignMonth?: string; // e.g. "2026-12"
  campaignStartDate?: string; // e.g. "2026-12-01"
  campaignEndDate?: string; // e.g. "2026-12-11"
  eventDate?: string; // e.g. "2026-12-12"
  briefBudget?: number;
  creativeGuidelines: string[];
  cta: string;
  mechanisms: ExtractedCampaignMechanism[];
  provenance: ProvenanceEntry[];
}

export interface ValidationIssue {
  code: string;
  field: string;
  message: string;
  severity: 'error' | 'warning';
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

export interface BudgetOption {
  id: string;
  description: string;
  suggestedSpots?: number;
  estimatedMaxReserved?: number;
}

export interface BudgetCalculation {
  campaignMonth: string;
  monthlyCashBudget: number;
  existingCommitments: number | null;
  availableMonthlyBudget: number;
  briefStatedBudget?: number;
  maxReserved: number;
  expectedSpend: number;
  remainingBudgetAfterMaxReserved: number;
  remainingBudgetAfterExpectedSpend: number;
  hasConflict: boolean;
  conflictReason?: string;
  options: BudgetOption[];
}

export interface GoalContribution {
  adVideos: number;
  storeVisits: number;
  monthlyTargets: {
    adVideos: number;
    storeVisits: number;
  };
}

export interface CampaignDraft {
  id: string;
  buildId: string;
  brandId: string;
  title: string;
  campaignType: CampaignType;
  creatorType: CreatorType;
  locationId: string | null;
  locationName: string | null;
  openingHours?: Record<string, string | string[]> | null;
  closureConflict?: ClosureConflict;
  productId: string | null;
  productName: string | null;
  productValue: number | null;
  spots: number;
  deliverables: string;
  videosPerCreator: number | null;
  payPerCreator: number;
  storeCreditPerCreator: number;
  turnaroundDays: number;
  campaignMonth: string;
  campaignStartDate: string;
  campaignEndDate: string;
  postingDates: string[];
  creativeGuidelines: string[];
  cta: string;
  provenance: ProvenanceEntry[];
  assumptions: AssumptionEntry[];
  validationResults: ValidationResult;
  budgetCalculation: BudgetCalculation;
  goalContribution: GoalContribution;
  status: DraftStatus;
  createdAt: string;
  updatedAt: string;
}

export interface BuildRecord {
  id: string;
  brandId: string;
  brief: string;
  status: BuildStatus;
  idempotencyKey: string | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ClosureConflict {
  hasConflict: boolean;
  periods: Array<{
    startDate: string;
    endDate: string;
    reason?: string;
  }>;
}

export interface LaunchedCampaign {
  id: string;
  draftId: string;
  brandId: string;
  campaignSnapshot: CampaignDraft;
  launchedAt: string;
  closureConflict?: ClosureConflict;
}

export interface CombinedBuildSummary {
  campaignMonth: string;
  availableMonthlyBudget: number;
  briefStatedBudget?: number;
  totalMaxReserved: number;
  totalExpectedSpend: number;
  remainingBudgetAfterMaxReserved: number;
  remainingBudgetAfterExpectedSpend: number;
  hasConflict: boolean;
  conflictReason?: string;
  totalGoals: {
    adVideos: number;
    storeVisits: number;
    monthlyTargets: {
      adVideos: number;
      storeVisits: number;
    };
  };
}
