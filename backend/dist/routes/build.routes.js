import { Router } from 'express';
import { z } from 'zod';
import { calculateCombinedBuildSummary } from '../services/budget.service.js';
const createBuildSchema = z.object({
    brandId: z.string().min(1).default('northside-noodle'),
    brief: z.string().trim().min(1, 'Campaign brief cannot be empty.'),
    idempotencyKey: z.string().min(1).optional(),
    extractionOptions: z
        .object({
        mode: z.enum(['normal', 'slow', 'fail']).optional(),
        delayMs: z.number().int().nonnegative().optional(),
    })
        .optional(),
});
export function createBuildRoutes(buildService) {
    const router = Router();
    router.post('/', (req, res, next) => {
        try {
            const parsed = createBuildSchema.parse(req.body);
            const headerKey = req.header('Idempotency-Key');
            const result = buildService.submitBuild({
                brandId: parsed.brandId,
                brief: parsed.brief,
                idempotencyKey: parsed.idempotencyKey ?? headerKey ?? undefined,
                extractionOptions: parsed.extractionOptions,
            });
            res.status(result.deduplicated ? 200 : 202).json({
                build: result.build,
                deduplicated: result.deduplicated,
            });
        }
        catch (err) {
            next(err);
        }
    });
    router.get('/:id', (req, res, next) => {
        try {
            const build = buildService.getBuild(req.params.id);
            res.json({ build });
        }
        catch (err) {
            next(err);
        }
    });
    router.get('/:id/drafts', (req, res, next) => {
        try {
            const drafts = buildService.getBuildDrafts(req.params.id);
            const combinedSummary = calculateCombinedBuildSummary(drafts);
            res.json({ drafts, combinedSummary });
        }
        catch (err) {
            next(err);
        }
    });
    return router;
}
