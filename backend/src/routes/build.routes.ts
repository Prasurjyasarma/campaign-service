import { Router } from 'express';
import { z } from 'zod';
import { calculateCombinedBuildSummary } from '../services/budget.service.js';
import type { BuildService } from '../services/build.service.js';

const createBuildSchema = z
  .object({
    brandId: z.string().min(1).default('northside-noodle'),
    brief: z
      .string()
      .trim()
      .min(10, 'Campaign brief must be at least 10 characters.')
      .max(5000, 'Campaign brief cannot exceed 5000 characters.')
      .regex(/[a-zA-Z0-9]/, 'Campaign brief must contain letters or numbers.'),
    idempotencyKey: z.string().min(1).optional(),
    extractionOptions: z
      .object({
        mode: z.enum(['normal', 'slow', 'fail']).optional(),
        delayMs: z.number().int().nonnegative().max(30000).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export function createBuildRoutes(buildService: BuildService): Router {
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
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id', (req, res, next) => {
    try {
      const build = buildService.getBuild(req.params.id);
      res.json({ build });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id/drafts', (req, res, next) => {
    try {
      const drafts = buildService.getBuildDrafts(req.params.id);
      const combinedSummary = calculateCombinedBuildSummary(drafts);
      res.json({ drafts, combinedSummary });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/rebuild', (req, res, next) => {
    try {
      const report = buildService.rebuildBuild(req.params.id);
      res.json(report);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
