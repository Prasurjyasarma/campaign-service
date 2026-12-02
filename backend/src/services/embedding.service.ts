import { pipeline, type FeatureExtractionPipeline } from '@huggingface/transformers';

export interface EmbeddingProvider {
  embed(text: string): Promise<number[]>;
  embedBatch(texts: string[]): Promise<number[][]>;
}

export class SentenceTransformerEmbeddingService implements EmbeddingProvider {
  private pipelinePromise: Promise<FeatureExtractionPipeline> | null = null;
  private readonly modelName: string;

  constructor(modelName = process.env.EMBEDDING_MODEL ?? 'Xenova/all-MiniLM-L6-v2') {
    this.modelName = modelName;
  }

  private async getPipeline(): Promise<FeatureExtractionPipeline> {
    if (!this.pipelinePromise) {
      this.pipelinePromise = pipeline('feature-extraction', this.modelName, {
        dtype: 'fp32',
      }) as Promise<FeatureExtractionPipeline>;
    }
    return this.pipelinePromise;
  }

  async embed(text: string): Promise<number[]> {
    const extractor = await this.getPipeline();
    const output = await extractor(text, { pooling: 'mean', normalize: true });
    return Array.from(output.data as Float32Array);
  }

  async embedBatch(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    const results: number[][] = [];
    for (const text of texts) {
      results.push(await this.embed(text));
    }
    return results;
  }
}
