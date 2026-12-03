import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ZodError } from 'zod';
import { createDatabase } from './config/database.js';
import type { BriefExtractor } from './extractors/extractor.interface.js';
import { FixtureExtractor } from './extractors/fixture.extractor.js';
import { SemanticExtractor } from './extractors/semantic.extractor.js';
import type { BrandProfile, Clock } from './models/campaign.types.js';
import { systemClock } from './models/campaign.types.js';
import { BuildRepository } from './repositories/build.repository.js';
import { CampaignRepository } from './repositories/campaign.repository.js';
import { DraftRepository } from './repositories/draft.repository.js';
import { ProfileRepository } from './repositories/profile.repository.js';
import { createBuildRoutes } from './routes/build.routes.js';
import { createCampaignRoutes } from './routes/campaign.routes.js';
import { createDraftRoutes } from './routes/draft.routes.js';
import { BuildService, NotFoundError } from './services/build.service.js';
import { SentenceTransformerEmbeddingService } from './services/embedding.service.js';
import { ConflictError, LaunchService, ValidationError } from './services/launch.service.js';
import { ChromaVectorStore, indexBrandProfile } from './services/vector-store.service.js';
import { BuildWorker } from './workers/build.worker.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface AppDependencies {
  dbPath?: string;
  extractor?: BriefExtractor;
  profiles?: BrandProfile[];
  clock?: Clock;
}

export function createApp(deps: AppDependencies = {}) {
  const app = express();
  app.use(express.json());

  const clock = deps.clock ?? systemClock;
  const db = createDatabase(deps.dbPath ?? process.env.DB_PATH ?? './data/northside.db');
  const buildRepo = new BuildRepository(db);
  const draftRepo = new DraftRepository(db);
  const campaignRepo = new CampaignRepository(db);
  const profileRepo = new ProfileRepository(db, deps.profiles);
  let extractor: BriefExtractor;
  if (deps.extractor) {
    extractor = deps.extractor;
  } else if (process.env.EXTRACTOR_TYPE === 'fixture') {
    extractor = new FixtureExtractor();
  } else {
    const embeddings = new SentenceTransformerEmbeddingService();
    const vectorStore = new ChromaVectorStore(embeddings);
    extractor = new SemanticExtractor(vectorStore, profileRepo);

    const defaultProfile = profileRepo.findById('northside-noodle');
    if (defaultProfile) {
      void indexBrandProfile(vectorStore, defaultProfile).catch(() => {
        // ChromaDB may not be running in all environments; extractor degrades gracefully
      });
    }
  }

  const worker = new BuildWorker(db, buildRepo, draftRepo, profileRepo, extractor, clock);
  const buildService = new BuildService(buildRepo, draftRepo, profileRepo, worker, clock);
  const launchService = new LaunchService(db, draftRepo, campaignRepo, profileRepo, clock);

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.get('/api/profiles/:brandId', (req, res) => {
    const profile = profileRepo.findById(req.params.brandId);
    if (!profile) {
      res.status(404).json({ error: 'NotFound', message: 'Brand profile not found.' });
      return;
    }
    res.json(profile);
  });

  app.use('/api/builds', createBuildRoutes(buildService));
  app.use('/api/drafts', createDraftRoutes(buildService, launchService));
  app.use('/api/campaigns', createCampaignRoutes(launchService));

  // Serve static frontend files
  const frontendDir = path.resolve(__dirname, '../../frontend');
  app.use(express.static(frontendDir));

  // Structured error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ZodError) {
      res.status(400).json({
        error: 'ValidationError',
        message: 'Invalid request payload.',
        issues: err.issues,
      });
      return;
    }

    if (err instanceof NotFoundError) {
      res.status(404).json({
        error: 'NotFoundError',
        message: err.message,
      });
      return;
    }

    if (err instanceof ConflictError) {
      res.status(409).json({
        error: 'ConflictError',
        message: err.message,
      });
      return;
    }

    if (err instanceof ValidationError) {
      res.status(422).json({
        error: 'ValidationError',
        message: err.message,
        issues: err.details,
      });
      return;
    }

    const message = err instanceof Error ? err.message : 'Internal server error';
    res.status(500).json({
      error: 'InternalServerError',
      message,
    });
  });

  return app;
}
