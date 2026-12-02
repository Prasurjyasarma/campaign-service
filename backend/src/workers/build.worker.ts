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

      const extraction = await this.extractor.extract(build.brief, {
        ...options,
        brandId: build.brandId,
      });
      const drafts = planCampaignDrafts(build.id, extraction, profile, this.clock);
      const nowIso = this.clock.now().toISOString();

      withTransaction(this.db, () => {
        this.draftRepo.saveMany(drafts);
        this.buildRepo.updateStatus(build.id, 'completed', nowIso, null);
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown build error';
      this.buildRepo.updateStatus(build.id, 'failed', this.clock.now().toISOString(), message);
    }
  }
}
