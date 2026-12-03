import type { DatabaseSync } from 'node:sqlite';
import { withTransaction } from '../config/database.js';
import type { BriefExtractor, ExtractionOptions } from '../extractors/extractor.interface.js';
import type { Clock } from '../models/campaign.types.js';
import { systemClock } from '../models/campaign.types.js';
import { BuildRepository } from '../repositories/build.repository.js';
import { DraftRepository } from '../repositories/draft.repository.js';
import { ProfileRepository } from '../repositories/profile.repository.js';
import { planCampaignDrafts } from '../services/planner.service.js';

export class BuildWorker {
  private readonly activeBuilds = new Set<string>();

  constructor(
    private readonly db: DatabaseSync,
    private readonly buildRepo: BuildRepository,
    private readonly draftRepo: DraftRepository,
    private readonly profileRepo: ProfileRepository,
    private readonly extractor: BriefExtractor,
    private readonly clock: Clock = systemClock,
    private readonly extractionTimeoutMs: number = Number(process.env.EXTRACTION_TIMEOUT_MS ?? 30000),
  ) {}

  schedule(buildId: string, options?: ExtractionOptions): void {
    if (this.activeBuilds.has(buildId)) {
      return;
    }
    this.activeBuilds.add(buildId);

    // Run asynchronously in-process without blocking the HTTP response
    setImmediate(() => {
      void this.processBuild(buildId, options).finally(() => {
        this.activeBuilds.delete(buildId);
      });
    });
  }

  async processBuild(buildId: string, options?: ExtractionOptions): Promise<void> {
    const build = this.buildRepo.findById(buildId);
    if (!build || build.status !== 'processing') {
      return;
    }

    try {
      const profile = this.profileRepo.findById(build.brandId);
      if (!profile) {
        throw new Error(`Unknown brand profile: ${build.brandId}`);
      }

      let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
      const extraction = await Promise.race([
        this.extractor.extract(build.brief, {
          ...options,
          brandId: build.brandId,
        }),
        new Promise<never>((_, reject) => {
          timeoutHandle = setTimeout(() => {
            reject(new Error(`Extraction timed out after ${this.extractionTimeoutMs}ms`));
          }, this.extractionTimeoutMs);
        }),
      ]).finally(() => {
        if (timeoutHandle !== undefined) {
          clearTimeout(timeoutHandle);
        }
      });
      const drafts = planCampaignDrafts(build.id, extraction, profile, this.clock);
      const blockedReasons: string[] = [];
      const allowedDrafts: typeof drafts = [];

      for (const draft of drafts) {
        if (
          draft.campaignType !== 'in_store' ||
          !draft.locationId ||
          !draft.campaignStartDate ||
          !draft.campaignEndDate
        ) {
          allowedDrafts.push(draft);
          continue;
        }
        const location = profile.locations.find((loc) => loc.id === draft.locationId);
        const overlapping = (location?.closedPeriods ?? []).filter(
          (cp) =>
            draft.campaignStartDate! <= cp.endDate &&
            draft.campaignEndDate! >= cp.startDate,
        );
        if (overlapping.length === 0) {
          allowedDrafts.push(draft);
          continue;
        }

        const isFullyClosed = overlapping.some(
          (cp) =>
            draft.campaignStartDate! >= cp.startDate &&
            draft.campaignEndDate! <= cp.endDate,
        );
        const periodsText = overlapping
          .map((cp) => `${cp.startDate} to ${cp.endDate}${cp.reason ? ` (${cp.reason})` : ''}`)
          .join(', ');

        if (isFullyClosed) {
          blockedReasons.push(
            `In-Store campaign at ${draft.locationName ?? draft.locationId} (${draft.campaignStartDate} to ${draft.campaignEndDate}) blocked due to closed period: ${periodsText}.`,
          );
          continue;
        }

        allowedDrafts.push({
          ...draft,
          closureConflict: {
            hasConflict: true,
            periods: overlapping.map((cp) => ({
              startDate: cp.startDate,
              endDate: cp.endDate,
              reason: cp.reason,
            })),
          },
        });
      }

      if (allowedDrafts.length === 0 && blockedReasons.length > 0) {
        throw new Error(`Build unsuccessful: ${blockedReasons.join(' ')}`);
      }

      const nowIso = this.clock.now().toISOString();

      withTransaction(this.db, () => {
        this.draftRepo.saveMany(allowedDrafts);
        this.buildRepo.updateStatus(
          build.id,
          'completed',
          nowIso,
          blockedReasons.length > 0 ? blockedReasons.join(' ') : null,
        );
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown build error';
      this.buildRepo.updateStatus(build.id, 'failed', this.clock.now().toISOString(), message);
    }
  }
}
