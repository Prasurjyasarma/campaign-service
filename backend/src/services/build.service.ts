import { v4 as uuidv4 } from 'uuid';
import type { ExtractionOptions } from '../extractors/extractor.interface.js';
import type { BuildRecord, CampaignDraft, Clock, ProvenanceEntry } from '../models/campaign.types.js';
import { systemClock } from '../models/campaign.types.js';
import { BuildRepository } from '../repositories/build.repository.js';
import { DraftRepository } from '../repositories/draft.repository.js';
import { ProfileRepository } from '../repositories/profile.repository.js';
import { validateDraft } from '../validators/campaign.validator.js';
import { BuildWorker } from '../workers/build.worker.js';
import { calculateDraftBudget } from './budget.service.js';
import { calculateGoalContribution } from './goal.service.js';
import { ConflictError } from './launch.service.js';

export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotFoundError';
  }
}

export class BuildService {
  constructor(
    private readonly buildRepo: BuildRepository,
    private readonly draftRepo: DraftRepository,
    private readonly profileRepo: ProfileRepository,
    private readonly worker: BuildWorker,
    private readonly clock: Clock = systemClock,
  ) {}

  submitBuild(input: {
    brandId: string;
    brief: string;
    idempotencyKey?: string;
    extractionOptions?: ExtractionOptions;
  }): { build: BuildRecord; deduplicated: boolean } {
    const profile = this.profileRepo.findById(input.brandId);
    if (!profile) {
      throw new NotFoundError(`Brand "${input.brandId}" not found.`);
    }

    if (input.idempotencyKey) {
      const existing = this.buildRepo.findByIdempotencyKey(input.idempotencyKey);
      if (existing) {
        if (existing.brandId !== input.brandId || existing.brief !== input.brief) {
          throw new ConflictError('Idempotency key already used with a different brand or brief.');
        }
        return { build: existing, deduplicated: true };
      }
    } else {
      const existing = this.buildRepo.findActiveByBrandAndBrief(input.brandId, input.brief);
      if (existing) {
        return { build: existing, deduplicated: true };
      }
    }

    const nowIso = this.clock.now().toISOString();
    const build: BuildRecord = {
      id: uuidv4(),
      brandId: input.brandId,
      brief: input.brief,
      status: 'processing',
      idempotencyKey: input.idempotencyKey ?? null,
      error: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    this.buildRepo.create(build);
    this.worker.schedule(build.id, input.extractionOptions);

    return { build, deduplicated: false };
  }

  getBuild(buildId: string): BuildRecord {
    const build = this.buildRepo.findById(buildId);
    if (!build) {
      throw new NotFoundError(`Build "${buildId}" not found.`);
    }
    return build;
  }

  getBuildDrafts(buildId: string): CampaignDraft[] {
    this.getBuild(buildId);
    return this.draftRepo.findByBuildId(buildId);
  }

  getDraft(draftId: string): CampaignDraft {
    const draft = this.draftRepo.findById(draftId);
    if (!draft) {
      throw new NotFoundError(`Draft "${draftId}" not found.`);
    }
    return draft;
  }

  splitDraft(draftId: string): CampaignDraft[] {
    const draft = this.getDraft(draftId);
    const periods = [...(draft.closureConflict?.periods ?? [])].sort((a, b) =>
      a.startDate.localeCompare(b.startDate),
    );
    if (!draft.campaignStartDate || !draft.campaignEndDate || periods.length === 0) {
      return [draft];
    }

    const addDays = (isoDate: string, days: number): string => {
      const [y, m, d] = isoDate.split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d + days));
      return dt.toISOString().slice(0, 10);
    };

    const windows: Array<{ startDate: string; endDate: string }> = [];
    let cursor = draft.campaignStartDate;

    for (const cp of periods) {
      if (cp.endDate < cursor) continue;
      if (cp.startDate > draft.campaignEndDate) break;
      if (cursor < cp.startDate) {
        windows.push({ startDate: cursor, endDate: addDays(cp.startDate, -1) });
      }
      const nextDay = addDays(cp.endDate, 1);
      if (nextDay > cursor) {
        cursor = nextDay;
      }
    }
    if (cursor <= draft.campaignEndDate) {
      windows.push({ startDate: cursor, endDate: draft.campaignEndDate });
    }

    if (windows.length === 0) {
      return [draft];
    }

    const nowIso = this.clock.now().toISOString();
    const splitDrafts: CampaignDraft[] = windows.map((w) => ({
      ...draft,
      id: uuidv4(),
      title: `${draft.title} (${w.startDate} to ${w.endDate})`,
      campaignStartDate: w.startDate,
      campaignEndDate: w.endDate,
      closureConflict: undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
    }));

    this.draftRepo.saveMany(splitDrafts);
    this.draftRepo.deleteById(draft.id);
    return splitDrafts;
  }

  editDraft(
    draftId: string,
    patch: Partial<
      Pick<
        CampaignDraft,
        | 'title'
        | 'spots'
        | 'deliverables'
        | 'videosPerCreator'
        | 'payPerCreator'
        | 'storeCreditPerCreator'
        | 'turnaroundDays'
        | 'campaignStartDate'
        | 'campaignEndDate'
        | 'postingDates'
        | 'creativeGuidelines'
        | 'cta'
        | 'locationId'
        | 'locationName'
        | 'productId'
        | 'productName'
        | 'productValue'
      >
    >,
  ): CampaignDraft {
    const draft = this.getDraft(draftId);
    if (draft.status === 'launched') {
      throw new ConflictError(`Draft "${draftId}" has already been launched and cannot be edited.`);
    }

    const profile = this.profileRepo.findById(draft.brandId);
    if (!profile) {
      throw new NotFoundError(`Brand "${draft.brandId}" not found.`);
    }

    const updated: CampaignDraft = {
      ...draft,
      ...patch,
      status: draft.status === 'approved' ? 'draft' : draft.status,
      updatedAt: this.clock.now().toISOString(),
    };

    if (patch.locationId) {
      const matchedLoc = profile.locations.find((loc) => loc.id === patch.locationId);
      if (matchedLoc) {
        updated.locationId = matchedLoc.id;
        updated.locationName = matchedLoc.name;
        updated.openingHours = matchedLoc.openingHours ?? null;
      }
    }

    const provenance: ProvenanceEntry[] = [...draft.provenance];
    for (const [field, value] of Object.entries(patch)) {
      if (value === undefined) continue;
      const entry: ProvenanceEntry = {
        field,
        source: 'brand_edit',
        detail: 'Edited by brand after build',
      };
      const existingIdx = provenance.findIndex((p) => p.field === field);
      if (existingIdx >= 0) {
        provenance[existingIdx] = entry;
      } else {
        provenance.push(entry);
      }
    }
    updated.provenance = provenance;

    updated.budgetCalculation = calculateDraftBudget(profile, {
      payPerCreator: updated.payPerCreator,
      spots: updated.spots,
      campaignMonth: updated.campaignMonth,
    });

    updated.goalContribution = calculateGoalContribution(profile, {
      campaignType: updated.campaignType,
      creatorType: updated.creatorType,
      spots: updated.spots,
      videosPerCreator: updated.videosPerCreator,
    });

    // Recompute closureConflict for in_store drafts
    if (updated.campaignType === 'in_store' && updated.locationId) {
      const location = profile.locations.find(
        (loc) => loc.id === updated.locationId || loc.name === updated.locationName,
      );
      const overlapping = (location?.closedPeriods ?? []).filter(
        (cp) =>
          updated.campaignStartDate <= cp.endDate &&
          updated.campaignEndDate >= cp.startDate,
      );
      updated.closureConflict =
        overlapping.length > 0
          ? {
              hasConflict: true,
              periods: overlapping.map((cp) => ({
                startDate: cp.startDate,
                endDate: cp.endDate,
                reason: cp.reason,
              })),
            }
          : undefined;
    } else {
      updated.closureConflict = undefined;
    }

    updated.validationResults = validateDraft(updated, profile);
    this.draftRepo.update(updated);
    return updated;
  }

  rebuildBuild(buildId: string) {
    const build = this.getBuild(buildId);
    const profile = this.profileRepo.findById(build.brandId);
    if (!profile) {
      throw new NotFoundError(`Brand "${build.brandId}" not found.`);
    }

    const drafts = this.getBuildDrafts(buildId);
    const nowIso = this.clock.now().toISOString();
    const skippedLaunchedDraftIds: string[] = [];
    const updatedDrafts: CampaignDraft[] = [];
    const allBlockers: Array<{ draftId: string; code: string; field: string; message: string }> = [];

    const draftReports: Array<{
      draftId: string;
      title: string;
      changedFields: Array<{
        field: string;
        oldValue: unknown;
        newValue: unknown;
        reason: string;
      }>;
      effects: {
        goalDelta: { adVideos: number; storeVisits: number };
        budgetDelta: {
          availableMonthlyBudget: number;
          maxReserved: number;
          expectedSpend: number;
        };
      };
      blockers: Array<{ code: string; field: string; message: string }>;
    }> = [];

    const isBrandLocked = (draft: CampaignDraft, field: string): boolean => {
      for (let i = draft.provenance.length - 1; i >= 0; i--) {
        if (draft.provenance[i].field === field) {
          return (
            draft.provenance[i].source === 'brand_brief' ||
            draft.provenance[i].source === 'brand_edit'
          );
        }
      }
      return false;
    };

    for (const draft of drafts) {
      if (draft.status === 'launched') {
        skippedLaunchedDraftIds.push(draft.id);
        updatedDrafts.push(draft);
        continue;
      }

      const rebuilt: CampaignDraft = {
        ...draft,
        updatedAt: nowIso,
      };

      const changedFields: Array<{
        field: string;
        oldValue: unknown;
        newValue: unknown;
        reason: string;
      }> = [];

      const recordChange = (field: string, oldVal: unknown, newVal: unknown, reason: string) => {
        if (JSON.stringify(oldVal) !== JSON.stringify(newVal)) {
          changedFields.push({ field, oldValue: oldVal, newValue: newVal, reason });
        }
      };

      if (rebuilt.campaignType === 'in_store') {
        const defaults = profile.defaults.in_store;
        if (!isBrandLocked(draft, 'payPerCreator')) {
          recordChange('payPerCreator', draft.payPerCreator, defaults.payPerCreator, 'Updated from brand profile defaults');
          rebuilt.payPerCreator = defaults.payPerCreator;
        }
        if (!isBrandLocked(draft, 'turnaroundDays')) {
          recordChange('turnaroundDays', draft.turnaroundDays, defaults.turnaroundDays, 'Updated from brand profile defaults');
          rebuilt.turnaroundDays = defaults.turnaroundDays;
        }
        if (!isBrandLocked(draft, 'deliverables') && !isBrandLocked(draft, 'deliverable')) {
          recordChange('deliverables', draft.deliverables, defaults.deliverable, 'Updated from brand profile defaults');
          rebuilt.deliverables = defaults.deliverable;
        }
        const loc = profile.locations.find(
          (l) => l.id === rebuilt.locationId || l.name === rebuilt.locationName,
        );
        if (loc) {
          rebuilt.openingHours = loc.openingHours ?? null;
        }
      } else {
        const defaults = profile.defaults.ship_to_home;
        if (!isBrandLocked(draft, 'payPerCreator')) {
          recordChange('payPerCreator', draft.payPerCreator, defaults.payPerCreator, 'Updated from brand profile defaults');
          rebuilt.payPerCreator = defaults.payPerCreator;
        }
        if (!isBrandLocked(draft, 'turnaroundDays')) {
          recordChange('turnaroundDays', draft.turnaroundDays, defaults.turnaroundDays, 'Updated from brand profile defaults');
          rebuilt.turnaroundDays = defaults.turnaroundDays;
        }
        if (!isBrandLocked(draft, 'videosPerCreator')) {
          recordChange('videosPerCreator', draft.videosPerCreator, defaults.videosPerCreator, 'Updated from brand profile defaults');
          rebuilt.videosPerCreator = defaults.videosPerCreator;
        }
        if (!isBrandLocked(draft, 'deliverables') && !isBrandLocked(draft, 'deliverable')) {
          const v = rebuilt.videosPerCreator ?? defaults.videosPerCreator;
          const nextDeliv = `${v} Video${v === 1 ? '' : 's'}`;
          recordChange('deliverables', draft.deliverables, nextDeliv, 'Recomputed from videosPerCreator');
          rebuilt.deliverables = nextDeliv;
        }
        const prod = profile.products.find(
          (p) => p.id === rebuilt.productId || p.name === rebuilt.productName,
        );
        if (prod && !isBrandLocked(draft, 'productValue')) {
          recordChange('productValue', draft.productValue, prod.value, 'Updated from brand profile product catalog');
          rebuilt.productValue = prod.value;
        }
      }

      rebuilt.budgetCalculation = calculateDraftBudget(profile, {
        payPerCreator: rebuilt.payPerCreator,
        spots: rebuilt.spots,
        campaignMonth: rebuilt.campaignMonth,
      });

      rebuilt.goalContribution = calculateGoalContribution(profile, {
        campaignType: rebuilt.campaignType,
        creatorType: rebuilt.creatorType,
        spots: rebuilt.spots,
        videosPerCreator: rebuilt.videosPerCreator,
      });

      if (rebuilt.campaignType === 'in_store' && rebuilt.locationId) {
        const location = profile.locations.find(
          (loc) => loc.id === rebuilt.locationId || loc.name === rebuilt.locationName,
        );
        const overlapping = (location?.closedPeriods ?? []).filter(
          (cp) =>
            rebuilt.campaignStartDate <= cp.endDate &&
            rebuilt.campaignEndDate >= cp.startDate,
        );
        rebuilt.closureConflict =
          overlapping.length > 0
            ? {
                hasConflict: true,
                periods: overlapping.map((cp) => ({
                  startDate: cp.startDate,
                  endDate: cp.endDate,
                  reason: cp.reason,
                })),
              }
            : undefined;
      } else {
        rebuilt.closureConflict = undefined;
      }

      rebuilt.validationResults = validateDraft(rebuilt, profile);
      if (rebuilt.status === 'approved' && !rebuilt.validationResults.valid) {
        rebuilt.status = 'draft';
      }

      this.draftRepo.update(rebuilt);
      updatedDrafts.push(rebuilt);

      const blockers = rebuilt.validationResults.errors.map((e) => ({
        code: e.code,
        field: e.field,
        message: e.message,
      }));
      for (const b of blockers) {
        allBlockers.push({ draftId: rebuilt.id, ...b });
      }

      draftReports.push({
        draftId: rebuilt.id,
        title: rebuilt.title,
        changedFields,
        effects: {
          goalDelta: {
            adVideos: Number((rebuilt.goalContribution.adVideos - draft.goalContribution.adVideos).toFixed(2)),
            storeVisits: Number((rebuilt.goalContribution.storeVisits - draft.goalContribution.storeVisits).toFixed(2)),
          },
          budgetDelta: {
            availableMonthlyBudget: Number((rebuilt.budgetCalculation.availableMonthlyBudget - draft.budgetCalculation.availableMonthlyBudget).toFixed(2)),
            maxReserved: Number((rebuilt.budgetCalculation.maxReserved - draft.budgetCalculation.maxReserved).toFixed(2)),
            expectedSpend: Number((rebuilt.budgetCalculation.expectedSpend - draft.budgetCalculation.expectedSpend).toFixed(2)),
          },
        },
        blockers,
      });
    }

    const totalEffects = draftReports.reduce(
      (acc, r) => ({
        goalDelta: {
          adVideos: Number((acc.goalDelta.adVideos + r.effects.goalDelta.adVideos).toFixed(2)),
          storeVisits: Number((acc.goalDelta.storeVisits + r.effects.goalDelta.storeVisits).toFixed(2)),
        },
        budgetDelta: {
          maxReserved: Number((acc.budgetDelta.maxReserved + r.effects.budgetDelta.maxReserved).toFixed(2)),
          expectedSpend: Number((acc.budgetDelta.expectedSpend + r.effects.budgetDelta.expectedSpend).toFixed(2)),
        },
      }),
      {
        goalDelta: { adVideos: 0, storeVisits: 0 },
        budgetDelta: { maxReserved: 0, expectedSpend: 0 },
      },
    );

    return {
      buildId,
      drafts: updatedDrafts,
      skippedLaunchedDraftIds,
      draftReports,
      totalEffects,
      blockers: allBlockers,
    };
  }
}
