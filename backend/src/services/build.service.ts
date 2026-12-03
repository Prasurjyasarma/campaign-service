import { v4 as uuidv4 } from 'uuid';
import type { ExtractionOptions } from '../extractors/extractor.interface.js';
import type { BuildRecord, CampaignDraft, Clock } from '../models/campaign.types.js';
import { systemClock } from '../models/campaign.types.js';
import { BuildRepository } from '../repositories/build.repository.js';
import { DraftRepository } from '../repositories/draft.repository.js';
import { ProfileRepository } from '../repositories/profile.repository.js';
import { BuildWorker } from '../workers/build.worker.js';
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
}
