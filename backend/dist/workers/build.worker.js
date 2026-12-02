import { withTransaction } from '../config/database.js';
import { systemClock } from '../models/campaign.types.js';
import { planCampaignDrafts } from '../services/planner.service.js';
export class BuildWorker {
    db;
    buildRepo;
    draftRepo;
    profileRepo;
    extractor;
    clock;
    activeBuilds = new Set();
    constructor(db, buildRepo, draftRepo, profileRepo, extractor, clock = systemClock) {
        this.db = db;
        this.buildRepo = buildRepo;
        this.draftRepo = draftRepo;
        this.profileRepo = profileRepo;
        this.extractor = extractor;
        this.clock = clock;
    }
    schedule(buildId, options) {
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
    async processBuild(buildId, options) {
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
        }
        catch (err) {
            const message = err instanceof Error ? err.message : 'Unknown build error';
            this.buildRepo.updateStatus(build.id, 'failed', this.clock.now().toISOString(), message);
        }
    }
}
