import { v4 as uuidv4 } from 'uuid';
import { systemClock } from '../models/campaign.types.js';
export class NotFoundError extends Error {
    constructor(message) {
        super(message);
        this.name = 'NotFoundError';
    }
}
export class BuildService {
    buildRepo;
    draftRepo;
    profileRepo;
    worker;
    clock;
    constructor(buildRepo, draftRepo, profileRepo, worker, clock = systemClock) {
        this.buildRepo = buildRepo;
        this.draftRepo = draftRepo;
        this.profileRepo = profileRepo;
        this.worker = worker;
        this.clock = clock;
    }
    submitBuild(input) {
        const profile = this.profileRepo.findById(input.brandId);
        if (!profile) {
            throw new NotFoundError(`Brand "${input.brandId}" not found.`);
        }
        if (input.idempotencyKey) {
            const existing = this.buildRepo.findByIdempotencyKey(input.idempotencyKey);
            if (existing) {
                return { build: existing, deduplicated: true };
            }
        }
        const nowIso = this.clock.now().toISOString();
        const build = {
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
    getBuild(buildId) {
        const build = this.buildRepo.findById(buildId);
        if (!build) {
            throw new NotFoundError(`Build "${buildId}" not found.`);
        }
        return build;
    }
    getBuildDrafts(buildId) {
        this.getBuild(buildId);
        return this.draftRepo.findByBuildId(buildId);
    }
    getDraft(draftId) {
        const draft = this.draftRepo.findById(draftId);
        if (!draft) {
            throw new NotFoundError(`Draft "${draftId}" not found.`);
        }
        return draft;
    }
}
