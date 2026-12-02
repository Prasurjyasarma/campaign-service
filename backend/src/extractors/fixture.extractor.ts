import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ExtractionResult } from '../models/campaign.types.js';
import type { BriefExtractor, ExtractionOptions } from './extractor.interface.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export class FixtureExtractor implements BriefExtractor {
  private readonly fixturePath: string;
  private readonly defaultSlowDelayMs: number;

  constructor(options?: { fixturePath?: string; defaultSlowDelayMs?: number }) {
    this.fixturePath =
      options?.fixturePath ?? path.resolve(__dirname, '../../fixtures/extraction.json');
    this.defaultSlowDelayMs = options?.defaultSlowDelayMs ?? 5000;
  }

  async extract(_brief: string, options?: ExtractionOptions): Promise<ExtractionResult> {
    const mode = options?.mode ?? 'normal';

    if (mode === 'slow') {
      const delay = options?.delayMs ?? this.defaultSlowDelayMs;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }

    if (mode === 'fail') {
      throw new Error('Simulated extraction failure');
    }

    const raw = await fs.readFile(this.fixturePath, 'utf-8');
    return JSON.parse(raw) as ExtractionResult;
  }
}
