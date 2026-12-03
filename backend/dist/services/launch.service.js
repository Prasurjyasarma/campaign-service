import { v4 as uuidv4 } from 'uuid';
import { withTransaction } from '../config/database.js';
import { systemClock } from '../models/campaign.types.js';
import { validateDraft } from '../validators/campaign.validator.js';
import { calculateDraftBudget } from './budget.service.js';
import { calculateGoalContribution } from './goal.service.js';
import { NotFoundError } from './build.service.js';
export class ValidationError extends Error {
    details;
    constructor(message, details) {
        super(message);
        this.details = details;
        this.name = 'ValidationError';
    }
}
export class ConflictError extends Error {
    constructor(message) {
        super(message);
        this.name = 'ConflictError';
    }
}
export class LaunchService {
    db;
    draftRepo;
    campaignRepo;
    profileRepo;
    clock;
    constructor(db, draftRepo, campaignRepo, profileRepo, clock = systemClock) {
        this.db = db;
        this.draftRepo = draftRepo;
        this.campaignRepo = campaignRepo;
        this.profileRepo = profileRepo;
        this.clock = clock;
    }
    previewDraft(draftId, input = {}) {
        const draft = this.draftRepo.findById(draftId);
        if (!draft) {
            throw new NotFoundError(`Draft "${draftId}" not found.`);
        }
        const profile = this.profileRepo.findById(draft.brandId);
        if (!profile) {
            throw new NotFoundError(`Brand "${draft.brandId}" not found.`);
        }
        const updated = { ...draft };
        if (input.spots !== undefined) {
            updated.spots = input.spots;
            updated.assumptions = updated.assumptions.map((a) => a.field === 'spots' ? { ...a, value: input.spots, confirmed: true } : a);
        }
        if (input.confirmAssumptions) {
            updated.assumptions = updated.assumptions.map((a) => ({ ...a, confirmed: true }));
        }
        const launchedCommitments = this.campaignRepo.getLaunchedReservedForMonth(updated.brandId, updated.campaignMonth);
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
        }
        updated.updatedAt = this.clock.now().toISOString();
        this.draftRepo.update(updated);
        return updated;
    }
    launchDraft(draftId, input = {}) {
        // Idempotency: if already launched, return existing campaign
        const existing = this.campaignRepo.findByDraftId(draftId);
        if (existing) {
            return { campaign: existing, alreadyLaunched: true };
        }
        const draft = this.draftRepo.findById(draftId);
        if (!draft) {
            throw new NotFoundError(`Draft "${draftId}" not found.`);
        }
        const profile = this.profileRepo.findById(draft.brandId);
        if (!profile) {
            throw new NotFoundError(`Brand "${draft.brandId}" not found.`);
        }
        // Check for mismatch against approved draft
        if (input.expectedUpdatedAt && input.expectedUpdatedAt !== draft.updatedAt) {
            throw new ConflictError(`Draft has changed since approval (expected updatedAt ${input.expectedUpdatedAt}, actual ${draft.updatedAt}).`);
        }
        if (input.expectedSpots !== undefined && input.expectedSpots !== draft.spots) {
            throw new ConflictError(`Draft spots (${draft.spots}) do not match approved spots (${input.expectedSpots}).`);
        }
        // Revalidate draft before launching
        const validation = validateDraft(draft, profile);
        if (!validation.valid) {
            throw new ValidationError('Draft failed validation at launch.', validation.errors);
        }
        // Enforce monthly budget across all launched campaigns for this brand & month
        const launchedCommitments = this.campaignRepo.getLaunchedReservedForMonth(draft.brandId, draft.campaignMonth);
        const liveBudget = calculateDraftBudget(profile, {
            payPerCreator: draft.payPerCreator,
            spots: draft.spots,
            campaignMonth: draft.campaignMonth,
            briefStatedBudget: draft.budgetCalculation.briefStatedBudget,
            launchedCommitments,
        });
        if (liveBudget.maxReserved > liveBudget.availableMonthlyBudget) {
            throw new ConflictError(`Cannot launch: $${liveBudget.maxReserved} exceeds remaining ${draft.campaignMonth} budget ($${liveBudget.availableMonthlyBudget} available after $${launchedCommitments} in launched campaigns).`);
        }
        const nowIso = this.clock.now().toISOString();
        const launchedDraft = {
            ...draft,
            status: 'launched',
            updatedAt: nowIso,
        };
        const campaign = {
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
    getCampaign(campaignId) {
        const campaign = this.campaignRepo.findById(campaignId);
        if (!campaign) {
            throw new NotFoundError(`Campaign "${campaignId}" not found.`);
        }
        return campaign;
    }
    listCampaigns() {
        return this.campaignRepo.findAll();
    }
}
