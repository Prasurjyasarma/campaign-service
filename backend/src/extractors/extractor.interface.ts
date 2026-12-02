import type { ExtractionResult } from '../models/campaign.types.js';

export type ExtractionMode = 'normal' | 'slow' | 'fail';

export interface ExtractionOptions {
  mode?: ExtractionMode;
  delayMs?: number;
  brandId?: string;
}

export interface BriefExtractor {
  extract(brief: string, options?: ExtractionOptions): Promise<ExtractionResult>;
}
