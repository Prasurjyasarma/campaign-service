import { Router } from 'express';
export function createCampaignRoutes(launchService) {
    const router = Router();
    router.get('/:id', (req, res, next) => {
        try {
            const campaign = launchService.getCampaign(req.params.id);
            res.json({ campaign });
        }
        catch (err) {
            next(err);
        }
    });
    return router;
}
