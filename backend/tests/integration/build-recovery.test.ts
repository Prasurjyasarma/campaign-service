import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDatabase } from '../../src/config/database.js';
import type { BriefExtractor } from '../../src/extractors/extractor.interface.js';
import { BuildRepository } from '../../src/repositories/build.repository.js';
import { DraftRepository } from '../../src/repositories/draft.repository.js';
import { ProfileRepository } from '../../src/repositories/profile.repository.js';
import { BuildWorker } from '../../src/workers/build.worker.js';

describe('F9: Build timeout & startup recovery', () => {
  it('marks a build as failed when extraction exceeds extractionTimeoutMs', async () => {
    const db = createDatabase(':memory:');
    const buildRepo = new BuildRepository(db);
    const draftRepo = new DraftRepository(db);
    const profileRepo = new ProfileRepository(db);

    const hangingExtractor: BriefExtractor = {
      extract: () => new Promise(() => {}),
    };

    const worker = new BuildWorker(db, buildRepo, draftRepo, profileRepo, hangingExtractor, undefined, 40);
    buildRepo.create({
      id: 'build-timeout-1',
      brandId: 'northside-noodle',
      brief: 'Hanging brief test',
      status: 'processing',
      idempotencyKey: null,
      error: null,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    });

    await worker.processBuild('build-timeout-1');
    const updated = buildRepo.findById('build-timeout-1');
    expect(updated?.status).toBe('failed');
    expect(updated?.error).toContain('Extraction timed out after 40ms');
  });

  it('marks pre-existing processing builds as failed on createApp startup', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-f9-'));
    const dbPath = path.join(tmpDir, 'test.db');

    const db = createDatabase(dbPath);
    const buildRepo = new BuildRepository(db);
    buildRepo.create({
      id: 'stuck-build-1',
      brandId: 'northside-noodle',
      brief: 'Interrupted brief',
      status: 'processing',
      idempotencyKey: null,
      error: null,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    });
    db.close();

    createApp({ dbPath });

    const verifyDb = createDatabase(dbPath);
    const verifyRepo = new BuildRepository(verifyDb);
    const recovered = verifyRepo.findById('stuck-build-1');
    expect(recovered?.status).toBe('failed');
    expect(recovered?.error).toBe('Build interrupted by server restart');
    verifyDb.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
});
