import { pipeline } from '@huggingface/transformers';
export class SentenceTransformerEmbeddingService {
    pipelinePromise = null;
    modelName;
    constructor(modelName = process.env.EMBEDDING_MODEL ?? 'Xenova/all-MiniLM-L6-v2') {
        this.modelName = modelName;
    }
    async getPipeline() {
        if (!this.pipelinePromise) {
            this.pipelinePromise = pipeline('feature-extraction', this.modelName, {
                dtype: 'fp32',
            });
        }
        return this.pipelinePromise;
    }
    async embed(text) {
        const extractor = await this.getPipeline();
        const output = await extractor(text, { pooling: 'mean', normalize: true });
        return Array.from(output.data);
    }
    async embedBatch(texts) {
        if (texts.length === 0)
            return [];
        const results = [];
        for (const text of texts) {
            results.push(await this.embed(text));
        }
        return results;
    }
}
