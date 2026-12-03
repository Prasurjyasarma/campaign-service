import { Router } from 'express';
import { z } from 'zod';
import type { ProfileRepository } from '../repositories/profile.repository.js';

const closedPeriodSchema = z
  .object({
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    reason: z.string().optional(),
  })
  .strict();

const brandLocationSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    address: z.string().optional(),
    openingHours: z.record(z.union([z.string(), z.array(z.string())])),
    closedPeriods: z.array(closedPeriodSchema).optional(),
  })
  .strict();

const brandProductSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    value: z.number().nonnegative(),
  })
  .strict();

const brandProfileSchema = z
  .object({
    brandId: z.string().min(1).optional(),
    brandName: z.string().min(1),
    timezone: z.string().min(1),
    enabledCampaignTypes: z.array(z.enum(['in_store', 'ship_to_home'])).min(1),
    locations: z.array(brandLocationSchema),
    products: z.array(brandProductSchema),
    monthlyCashBudget: z.number().nonnegative(),
    existingCommitments: z.record(z.number().nonnegative()),
    monthlyGoals: z
      .object({
        adVideos: z.number().nonnegative(),
        storeVisits: z.number().nonnegative(),
      })
      .strict(),
    defaults: z
      .object({
        in_store: z
          .object({
            payPerCreator: z.number().nonnegative(),
            turnaroundDays: z.number().int().positive(),
            deliverable: z.string().min(1),
          })
          .strict(),
        ship_to_home: z
          .object({
            payPerCreator: z.number().nonnegative(),
            turnaroundDays: z.number().int().positive(),
            videosPerCreator: z.number().int().positive(),
          })
          .strict(),
      })
      .strict(),
    completionRate: z.number().min(0).max(1),
    maxSpotsPerCampaign: z.number().int().positive().optional(),
  })
  .strict();

export function createProfileRoutes(profileRepo: ProfileRepository): Router {
  const router = Router();

  router.get('/:brandId', (req, res) => {
    const profile = profileRepo.findById(req.params.brandId);
    if (!profile) {
      res.status(404).json({ error: 'NotFound', message: 'Brand profile not found.' });
      return;
    }
    res.json(profile);
  });

  router.put('/:brandId', (req, res, next) => {
    try {
      const parsed = brandProfileSchema.parse(req.body ?? {});
      const profile = profileRepo.upsert({
        ...parsed,
        brandId: req.params.brandId,
      });
      res.json(profile);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
