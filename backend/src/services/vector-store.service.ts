import { ChromaClient, type Collection } from 'chromadb';
import type { BrandProfile } from '../models/campaign.types.js';
import type { EmbeddingProvider } from './embedding.service.js';

export interface KnowledgeChunkMetadata {
  brandId: string;
  category: string;
  source: string;
  [key: string]: string | number | boolean;
}

export interface KnowledgeChunk {
  id: string;
  text: string;
  metadata: KnowledgeChunkMetadata;
}

export interface RetrievedChunk {
  id: string;
  text: string;
  metadata: KnowledgeChunkMetadata;
  similarity: number;
}

export interface VectorQueryOptions {
  brandId: string;
  topK?: number;
  minSimilarity?: number;
}

export interface VectorStore {
  upsertChunks(chunks: KnowledgeChunk[]): Promise<void>;
  query(queryText: string, options: VectorQueryOptions): Promise<RetrievedChunk[]>;
}

export class VectorStoreError extends Error {
  constructor(message: string, public readonly causeError?: unknown) {
    super(message);
    this.name = 'VectorStoreError';
  }
}

export class ChromaVectorStore implements VectorStore {
  private readonly client: ChromaClient;
  private readonly collectionName: string;
  private collectionPromise: Promise<Collection> | null = null;

  constructor(
    private readonly embeddings: EmbeddingProvider,
    options?: { url?: string; collectionName?: string },
  ) {
    const url = options?.url ?? process.env.CHROMA_URL ?? 'http://localhost:8000';
    this.client = new ChromaClient({ path: url });
    this.collectionName = options?.collectionName ?? 'campaign_knowledge';
  }

  private async getCollection(): Promise<Collection> {
    if (!this.collectionPromise) {
      this.collectionPromise = this.client
        .getOrCreateCollection({
          name: this.collectionName,
          embeddingFunction: {
            generate: (texts: string[]) => this.embeddings.embedBatch(texts),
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

  async upsertChunks(chunks: KnowledgeChunk[]): Promise<void> {
    if (chunks.length === 0) return;

    try {
      const collection = await this.getCollection();
      const vectors = await this.embeddings.embedBatch(chunks.map((c) => c.text));

      await collection.upsert({
        ids: chunks.map((c) => c.id),
        embeddings: vectors,
        documents: chunks.map((c) => c.text),
        metadatas: chunks.map((c) => c.metadata),
      });
    } catch (err) {
      if (err instanceof VectorStoreError) throw err;
      throw new VectorStoreError('Failed to upsert knowledge chunks into ChromaDB.', err);
    }
  }

  async query(queryText: string, options: VectorQueryOptions): Promise<RetrievedChunk[]> {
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

      const retrieved: RetrievedChunk[] = [];
      for (let i = 0; i < ids.length; i++) {
        const distance = distances[i] ?? 1;
        const similarity = Math.max(0, 1 - distance);
        if (similarity < minSimilarity) continue;

        const doc = docs[i];
        const meta = metas[i] as KnowledgeChunkMetadata | null;
        if (!doc || !meta) continue;

        retrieved.push({
          id: ids[i],
          text: doc,
          metadata: meta,
          similarity,
        });
      }

      return retrieved;
    } catch (err) {
      if (err instanceof VectorStoreError) throw err;
      throw new VectorStoreError('Failed to query ChromaDB for semantic context.', err);
    }
  }
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function buildBrandKnowledgeChunks(profile: BrandProfile): KnowledgeChunk[] {
  const chunks: KnowledgeChunk[] = [];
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
      .map(([day, span]) => {
        const formatted = Array.isArray(span) ? (span.length > 0 ? span.join(', ') : 'closed') : span;
        return `${day}: ${formatted}`;
      })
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

export async function indexBrandProfile(
  vectorStore: VectorStore,
  profile: BrandProfile,
): Promise<number> {
  const chunks = buildBrandKnowledgeChunks(profile);
  await vectorStore.upsertChunks(chunks);
  return chunks.length;
}
