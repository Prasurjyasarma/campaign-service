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
function slugify(value) {
    return value
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
}
export function buildBrandKnowledgeChunks(profile) {
    const chunks = [];
    const brandId = profile.brandId;
    chunks.push({
        id: `${brandId}::brand_overview::main`,
        text: `${profile.brandName} supports ${profile.enabledCampaignTypes.join(' and ')} campaigns. Default turnaround is ${profile.defaults.in_store.turnaroundDays} days (in-store) / ${profile.defaults.ship_to_home.turnaroundDays} days (ship-to-home).`,
        metadata: {
            brandId,
            category: 'brand_overview',
            source: 'brand_profile',
            brandName: profile.brandName,
        },
    });
    for (const loc of profile.locations) {
        const hours = Object.entries(loc.openingHours)
            .map(([day, span]) => `${day}: ${span}`)
            .join(', ');
        chunks.push({
            id: `${brandId}::location::${slugify(loc.id || loc.name)}`,
            text: `${profile.brandName} location ${loc.name} (${loc.address ?? 'Chicago'}). Opening hours: ${hours || 'standard hours'}.`,
            metadata: {
                brandId,
                category: 'location',
                source: 'brand_profile',
                locationName: loc.name,
                locationId: loc.id,
            },
        });
    }
    for (const product of profile.products ?? []) {
        chunks.push({
            id: `${brandId}::product::${slugify(product.name)}`,
            text: `${profile.brandName} ship-to-home product: ${product.name} (value $${product.value}).`,
            metadata: {
                brandId,
                category: 'product',
                source: 'brand_profile',
                productName: product.name,
            },
        });
    }
    chunks.push({
        id: `${brandId}::creator_requirements::in_store`,
        text: `In-store campaigns for ${profile.brandName} require influencers or food bloggers to visit a physical location, with minimum $30 total compensation (cash + store credit).`,
        metadata: {
            brandId,
            category: 'creator_requirements',
            source: 'campaign_guidelines',
            campaignType: 'in_store',
        },
    });
    chunks.push({
        id: `${brandId}::creator_requirements::ship_to_home`,
        text: `Ship-to-home campaigns for ${profile.brandName} send products like ramen kits to UGC creators at home to film unboxing and tasting content.`,
        metadata: {
            brandId,
            category: 'creator_requirements',
            source: 'campaign_guidelines',
            campaignType: 'ship_to_home',
        },
    });
    return chunks;
}
export async function indexBrandProfile(vectorStore, profile) {
    const chunks = buildBrandKnowledgeChunks(profile);
    await vectorStore.upsertChunks(chunks);
    return chunks.length;
}
