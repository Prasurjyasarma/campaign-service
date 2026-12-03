import { v4 as uuidv4 } from 'uuid';
import type { DatabaseSync } from 'node:sqlite';
import { withTransaction } from '../config/database.js';
import type {
  CampaignDraft,
  Clock,
  LaunchedCampaign,
} from '../models/campaign.types.js';
import { systemClock } from '../models/campaign.types.js';
import { CampaignRepository } from '../repositories/campaign.repository.js';
import { DraftRepository } from '../repositories/draft.repository.js';
import { ProfileRepository } from '../repositories/profile.repository.js';
import { validateDraft } from '../validators/campaign.validator.js';
import { calculateDraftBudget } from './budget.service.js';
import { calculateGoalContribution } from './goal.service.js';
import { NotFoundError } from './build.service.js';

export class ValidationError extends Error {
  constructor(
    message: string,
    public readonly details: unknown,
  ) {
    super(message);
    this.name = 'ValidationError';
  }
}

export class ConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConflictError';
  }
}

export interface PreviewInput {
  spots?: number;
  confirmAssumptions?: boolean;
  approve?: boolean;
}

export interface LaunchInput {
  expectedUpdatedAt?: string;
  expectedSpots?: number;
}

export class LaunchService {
  constructor(
    private readonly db: DatabaseSync,
    private readonly draftRepo: DraftRepository,
    private readonly campaignRepo: CampaignRepository,
    private readonly profileRepo: ProfileRepository,
    private readonly clock: Clock = systemClock,
  ) {}

  previewDraft(draftId: string, input: PreviewInput = {}): CampaignDraft {
    const draft = this.draftRepo.findById(draftId);
    if (!draft) {
      throw new NotFoundError(`Draft "${draftId}" not found.`);
    }

    const profile = this.profileRepo.findById(draft.brandId);
    if (!profile) {
      throw new NotFoundError(`Brand "${draft.brandId}" not found.`);
    }

    const updated: CampaignDraft = { ...draft };

    if (input.spots !== undefined) {
      updated.spots = input.spots;
      updated.assumptions = updated.assumptions.map((a) =>
        a.field === 'spots' ? { ...a, value: input.spots, confirmed: true } : a,
      );
    }

    if (input.confirmAssumptions) {
      updated.assumptions = updated.assumptions.map((a) => ({ ...a, confirmed: true }));
    }

    const launchedCommitments = this.campaignRepo.getLaunchedReservedForMonth(
      updated.brandId,
      updated.campaignMonth,
    );

    updated.budgetCalculation = calculateDraftBudget(profile, {
      payPerCreator: updated.payPerCreator,
      spots: updated.spots,
      campaignMonth: updated.campaignMonth,
      briefStatedBudget: updated.budgetCalculation.briefStatedBudget,
      launchedCommitments,
    });

    updated.goalContribution = calculateGoalContribution(profile, {
      campaignType: updated.campaignType,
      creatorType: updated.creatorType,
      spots: updated.spots,
      videosPerCreator: updated.videosPerCreator,
    });

    updated.validationResults = validateDraft(updated, profile);

    if (input.approve && updated.validationResults.valid && updated.status === 'draft') {
      updated.status = 'approved';
    } else if (!input.approve && updated.status === 'approved') {
      updated.status = 'draft';
    }

    updated.updatedAt = this.clock.now().toISOString();
    this.draftRepo.update(updated);

    return updated;
  }

  launchDraft(
    draftId: string,
    input: LaunchInput = {},
  ): { campaign: LaunchedCampaign; alreadyLaunched: boolean } {
    // Idempotency: if already launched, return existing campaign
    const existing = this.campaignRepo.findByDraftId(draftId);
    if (existing) {
      return { campaign: existing, alreadyLaunched: true };
    }

    const draft = this.draftRepo.findById(draftId);
    if (!draft) {
      throw new NotFoundError(`Draft "${draftId}" not found.`);
    }

    if (draft.status !== 'approved') {
      throw new ConflictError(`Draft "${draftId}" must be approved before launching.`);
    }

    const profile = this.profileRepo.findById(draft.brandId);
    if (!profile) {
      throw new NotFoundError(`Brand "${draft.brandId}" not found.`);
    }

    // Check for mismatch against approved draft
    if (input.expectedUpdatedAt && input.expectedUpdatedAt !== draft.updatedAt) {
      throw new ConflictError(
        `Draft has changed since approval (expected updatedAt ${input.expectedUpdatedAt}, actual ${draft.updatedAt}).`,
      );
    }
    if (input.expectedSpots !== undefined && input.expectedSpots !== draft.spots) {
      throw new ConflictError(
        `Draft spots (${draft.spots}) do not match approved spots (${input.expectedSpots}).`,
      );
    }

    // Revalidate draft before launching
    const validation = validateDraft(draft, profile);
    if (!validation.valid) {
      throw new ValidationError('Draft failed validation at launch.', validation.errors);
    }

    if (draft.status !== 'approved') {
      throw new ConflictError(`Draft "${draftId}" must be approved before launching.`);
    }

    // Enforce monthly budget across all launched campaigns for this brand & month
    const launchedCommitments = this.campaignRepo.getLaunchedReservedForMonth(
      draft.brandId,
      draft.campaignMonth,
    );
    const liveBudget = calculateDraftBudget(profile, {
      payPerCreator: draft.payPerCreator,
      spots: draft.spots,
      campaignMonth: draft.campaignMonth,
      briefStatedBudget: draft.budgetCalculation.briefStatedBudget,
      launchedCommitments,
    });
    if (liveBudget.maxReserved > liveBudget.availableMonthlyBudget) {
      throw new ConflictError(
        `Cannot launch: $${liveBudget.maxReserved} exceeds remaining ${draft.campaignMonth} budget ($${liveBudget.availableMonthlyBudget} available after $${launchedCommitments} in launched campaigns).`,
      );
    }

    const nowIso = this.clock.now().toISOString();
    const launchedDraft: CampaignDraft = {
      ...draft,
      status: 'launched',
      updatedAt: nowIso,
    };

    const campaign: LaunchedCampaign = {
      id: uuidv4(),
      draftId: draft.id,
      brandId: draft.brandId,
      campaignSnapshot: launchedDraft,
      launchedAt: nowIso,
    };

    withTransaction(this.db, () => {
      this.draftRepo.update(launchedDraft);
      this.campaignRepo.create(campaign);
    });

    return { campaign, alreadyLaunched: false };
  }

  getCampaign(campaignId: string): LaunchedCampaign {
    const campaign = this.campaignRepo.findById(campaignId);
    if (!campaign) {
      throw new NotFoundError(`Campaign "${campaignId}" not found.`);
    }
    return campaign;
  }

  listCampaigns(): LaunchedCampaign[] {
    const campaigns = this.campaignRepo.findAll();
    const profileCache = new Map<string, ReturnType<ProfileRepository['findById']>>();

    return campaigns.map((campaign) => {
      const snap = campaign.campaignSnapshot;
      if (
        snap.campaignType !== 'in_store' ||
        !snap.locationId ||
        !snap.campaignStartDate ||
        !snap.campaignEndDate
      ) {
        return campaign;
      }

      if (!profileCache.has(campaign.brandId)) {
        profileCache.set(campaign.brandId, this.profileRepo.findById(campaign.brandId));
      }
      const profile = profileCache.get(campaign.brandId);
      const location = profile?.locations.find((loc) => loc.id === snap.locationId);
      const closedPeriods = location?.closedPeriods ?? [];

      const overlapping = closedPeriods.filter(
        (cp) =>
          snap.campaignStartDate! <= cp.endDate &&
          snap.campaignEndDate! >= cp.startDate,
      );

      if (overlapping.length === 0) {
        return {
          ...campaign,
          closureConflict: { hasConflict: false, periods: [] },
        };
      }

      return {
        ...campaign,
        closureConflict: {
          hasConflict: true,
          periods: overlapping.map((cp) => ({
            startDate: cp.startDate,
            endDate: cp.endDate,
            reason: cp.reason,
          })),
        },
      };
    });
  }
}
