import { Router } from 'express';
import { z } from 'zod';
import type { BuildService } from '../services/build.service.js';
import type { LaunchService } from '../services/launch.service.js';

const previewSchema = z
  .object({
    spots: z.number().int().nonnegative().max(1000).optional(),
    confirmAssumptions: z.boolean().optional(),
    approve: z.boolean().optional(),
  })
  .strict();

const launchSchema = z
  .object({
    expectedUpdatedAt: z.string().datetime().optional(),
    expectedSpots: z.number().int().positive().max(1000).optional(),
  })
  .strict();

const editDraftSchema = z
  .object({
    title: z.string().min(1).optional(),
    spots: z.number().int().positive().max(1000).optional(),
    deliverables: z.string().min(1).optional(),
    videosPerCreator: z.number().int().nonnegative().nullable().optional(),
    payPerCreator: z.number().nonnegative().optional(),
    storeCreditPerCreator: z.number().nonnegative().optional(),
    turnaroundDays: z.number().int().positive().optional(),
    campaignStartDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    campaignEndDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    postingDates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).optional(),
    creativeGuidelines: z.array(z.string()).optional(),
    cta: z.string().optional(),
    locationId: z.string().min(1).nullable().optional(),
    locationName: z.string().min(1).nullable().optional(),
    productId: z.string().min(1).nullable().optional(),
    productName: z.string().min(1).nullable().optional(),
    productValue: z.number().nonnegative().nullable().optional(),
  })
  .strict();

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

  router.patch('/:id', (req, res, next) => {
    try {
      const parsed = editDraftSchema.parse(req.body ?? {});
      const draft = buildService.editDraft(req.params.id, parsed);
      res.json({ draft });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/split', (req, res, next) => {
    try {
      const drafts = buildService.splitDraft(req.params.id);
      res.json({ drafts });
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
