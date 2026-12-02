import { ChromaClient } from 'chromadb';
export class VectorStoreError extends Error {
    causeError;
    constructor(message, causeError) {
        super(message);
        this.causeError = causeError;
        this.name = 'VectorStoreError';
    }
}
export class ChromaVectorStore {
    embeddings;
    client;
    collectionName;
    collectionPromise = null;
    constructor(embeddings, options) {
        this.embeddings = embeddings;
        const url = options?.url ?? process.env.CHROMA_URL ?? 'http://localhost:8000';
        this.client = new ChromaClient({ path: url });
        this.collectionName = options?.collectionName ?? 'campaign_knowledge';
    }
    async getCollection() {
        if (!this.collectionPromise) {
            this.collectionPromise = this.client
                .getOrCreateCollection({
                name: this.collectionName,
                embeddingFunction: {
                    generate: (texts) => this.embeddings.embedBatch(texts),
                },
                metadata: { 'hnsw:space': 'cosine' },
            })
                .catch((err) => {
                this.collectionPromise = null;
                throw new VectorStoreError('Failed to connect to ChromaDB collection.', err);
            });
        }
        return this.collectionPromise;
    }
    async upsertChunks(chunks) {
        if (chunks.length === 0)
            return;
        try {
            const collection = await this.getCollection();
            const vectors = await this.embeddings.embedBatch(chunks.map((c) => c.text));
            await collection.upsert({
                ids: chunks.map((c) => c.id),
                embeddings: vectors,
                documents: chunks.map((c) => c.text),
                metadatas: chunks.map((c) => c.metadata),
            });
        }
        catch (err) {
            if (err instanceof VectorStoreError)
                throw err;
            throw new VectorStoreError('Failed to upsert knowledge chunks into ChromaDB.', err);
        }
    }
    async query(queryText, options) {
        const topK = options.topK ?? 5;
        const minSimilarity = options.minSimilarity ?? 0.25;
        try {
            const collection = await this.getCollection();
            const queryEmbedding = await this.embeddings.embed(queryText);
            const results = await collection.query({
                queryEmbeddings: [queryEmbedding],
                nResults: topK,
                where: { brandId: options.brandId },
            });
            const ids = results.ids[0] ?? [];
            const docs = results.documents[0] ?? [];
            const metas = results.metadatas[0] ?? [];
            const distances = results.distances?.[0] ?? [];
            const retrieved = [];
            for (let i = 0; i < ids.length; i++) {
                const distance = distances[i] ?? 1;
                const similarity = Math.max(0, 1 - distance);
                if (similarity < minSimilarity)
                    continue;
                const doc = docs[i];
                const meta = metas[i];
                if (!doc || !meta)
                    continue;
                retrieved.push({
                    id: ids[i],
                    text: doc,
                    metadata: meta,
                    similarity,
                });
            }
            return retrieved;
        }
        catch (err) {
            if (err instanceof VectorStoreError)
                throw err;
            throw new VectorStoreError('Failed to query ChromaDB for semantic context.', err);
        }
    }
}
