import { Router } from 'express';
import { z } from 'zod';
import type { BuildService } from '../services/build.service.js';
import type { LaunchService } from '../services/launch.service.js';

const previewSchema = z.object({
  spots: z.number().int().optional(),
  confirmAssumptions: z.boolean().optional(),
  approve: z.boolean().optional(),
});

const launchSchema = z.object({
  expectedUpdatedAt: z.string().optional(),
  expectedSpots: z.number().int().optional(),
});

export function createDraftRoutes(
  buildService: BuildService,
  launchService: LaunchService,
): Router {
  const router = Router();

  router.get('/:id', (req, res, next) => {
    try {
      const draft = buildService.getDraft(req.params.id);
      res.json({ draft });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/preview', (req, res, next) => {
    try {
      const parsed = previewSchema.parse(req.body ?? {});
      const draft = launchService.previewDraft(req.params.id, parsed);
      res.json({ draft, validation: draft.validationResults });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/launch', (req, res, next) => {
    try {
      const parsed = launchSchema.parse(req.body ?? {});
      const result = launchService.launchDraft(req.params.id, parsed);
      res.status(result.alreadyLaunched ? 200 : 201).json({
        campaign: result.campaign,
        alreadyLaunched: result.alreadyLaunched,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
