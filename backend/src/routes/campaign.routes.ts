import { Router } from 'express';
import type { LaunchService } from '../services/launch.service.js';

export function createCampaignRoutes(launchService: LaunchService): Router {
  const router = Router();

  router.get('/', (_req, res, next) => {
    try {
      const campaigns = launchService.listCampaigns();
      res.json({ campaigns });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id', (req, res, next) => {
    try {
      const campaign = launchService.getCampaign(req.params.id);
      res.json({ campaign });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
