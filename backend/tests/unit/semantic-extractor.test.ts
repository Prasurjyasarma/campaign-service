import { describe, expect, it } from 'vitest';
import { createDatabase } from '../../src/config/database.js';
import { SemanticExtractor } from '../../src/extractors/semantic.extractor.js';
import type { BrandProfile } from '../../src/models/campaign.types.js';
import { ProfileRepository } from '../../src/repositories/profile.repository.js';
import { indexBrandProfile } from '../../src/services/knowledge-indexer.service.js';
import {
  VectorStoreError,
  type KnowledgeChunk,
  type RetrievedChunk,
  type VectorQueryOptions,
  type VectorStore,
} from '../../src/services/vector-store.service.js';

class InMemoryVectorStore implements VectorStore {
  public readonly store = new Map<string, KnowledgeChunk>();

  async upsertChunks(chunks: KnowledgeChunk[]): Promise<void> {
    for (const chunk of chunks) {
      this.store.set(chunk.id, chunk);
    }
  }

  async query(queryText: string, options: VectorQueryOptions): Promise<RetrievedChunk[]> {
    const tokens = new Set(
      queryText
        .toLowerCase()
        .split(/\W+/)
        .filter((t) => t.length > 2),
    );
    const topK = options.topK ?? 5;
    const minSimilarity = options.minSimilarity ?? 0.1;

    const scored: RetrievedChunk[] = [];
    for (const chunk of this.store.values()) {
      if (chunk.metadata.brandId !== options.brandId) continue;

      const chunkTokens = chunk.text
        .toLowerCase()
        .split(/\W+/)
        .filter((t) => t.length > 2);
      const overlap = chunkTokens.filter((t) => tokens.has(t)).length;
      const similarity = chunkTokens.length > 0 ? Math.min(1, overlap / Math.sqrt(chunkTokens.length)) : 0;

      if (similarity >= minSimilarity) {
        scored.push({
          id: chunk.id,
          text: chunk.text,
          metadata: chunk.metadata,
          similarity,
        });
      }
    }

    return scored.sort((a, b) => b.similarity - a.similarity).slice(0, topK);
  }
}

const OTHER_BRAND: BrandProfile = {
  brandId: 'other-brand',
  brandName: 'Other Brand',
  monthlyBudget: 5000,
  enabledCampaignTypes: ['ship_to_home'],
  locations: [{ id: 'loc-other', name: 'Downtown', openingHours: { mon: '9-5' } }],
  products: [{ name: 'Secret Sauce', value: 25 }],
  defaults: {
    in_store: { payPerCreator: 35, turnaroundDays: 7, deliverable: '1 Reel' },
    ship_to_home: { payPerCreator: 40, turnaroundDays: 10, videosPerCreator: 1 },
  },
};

describe('SemanticExtractor & KnowledgeIndexer', () => {
  function setup() {
    const db = createDatabase(':memory:');
    const profileRepo = new ProfileRepository(db);
    const vectorStore = new InMemoryVectorStore();
    return { db, profileRepo, vectorStore };
  }

  it('extracts exact creator count, location, deliverable, and campaignType from brief', async () => {
    const { profileRepo, vectorStore } = setup();
    const profile = profileRepo.findById('northside-noodle')!;
    await indexBrandProfile(vectorStore, profile);

    const extractor = new SemanticExtractor(vectorStore, profileRepo);
    const result = await extractor.extract(
      'I want 4 influencers to visit Wicker Park and create Instagram Reels.',
      { brandId: 'northside-noodle' },
    );

    expect(result.brandName).toBe('Northside Noodle');
    expect(result.mechanisms).toHaveLength(1);
    expect(result.mechanisms[0]).toMatchObject({
      campaignType: 'in_store',
      creatorType: 'influencer',
      spots: 4,
      locationName: 'Wicker Park',
      deliverable: 'Instagram Reel',
    });
  });

  it('supports number words and creator noun variations', async () => {
    const { profileRepo, vectorStore } = setup();
    const extractor = new SemanticExtractor(vectorStore, profileRepo);

    const r1 = await extractor.extract('Need four creators to visit Wicker Park.');
    expect(r1.mechanisms[0].spots).toBe(4);

    const r2 = await extractor.extract('Looking for 4 food bloggers for our shop.');
    expect(r2.mechanisms[0].spots).toBe(4);
    expect(r2.mechanisms[0].creatorType).toBe('influencer');

    const r3 = await extractor.extract('Send a group of four influencers to Wicker Park.');
    expect(r3.mechanisms[0].spots).toBe(4);
  });

  it('extracts ship-to-home product and leaves vague spots as null', async () => {
    const { profileRepo, vectorStore } = setup();
    const profile = profileRepo.findById('northside-noodle')!;
    await indexBrandProfile(vectorStore, profile);

    const extractor = new SemanticExtractor(vectorStore, profileRepo);
    const result = await extractor.extract(
      'Ship our Chili Crunch Ramen Kit to a few creators at home for TikTok videos.',
      { brandId: 'northside-noodle' },
    );

    expect(result.mechanisms[0]).toMatchObject({
      campaignType: 'ship_to_home',
      creatorType: 'ugc',
      productName: 'Chili Crunch Ramen Kit',
      deliverable: 'TikTok Video',
      spots: null,
      spotsPhrase: 'a few creators',
    });
  });

  it('does not invent missing budget or dates', async () => {
    const { profileRepo, vectorStore } = setup();
    const extractor = new SemanticExtractor(vectorStore, profileRepo);

    const result = await extractor.extract('Need 2 influencers at Wicker Park.');
    expect(result.briefBudget).toBeUndefined();
    expect(result.eventDate).toBeUndefined();
    expect(result.campaignMonth).toBeUndefined();
  });

  it('explicit instructions override retrieved defaults and track provenance', async () => {
    const { profileRepo, vectorStore } = setup();
    const profile = profileRepo.findById('northside-noodle')!;
    await indexBrandProfile(vectorStore, profile);

    const extractor = new SemanticExtractor(vectorStore, profileRepo);
    const result = await extractor.extract(
      'CTA: Order online now! Creators must film in natural lighting. Visit Wicker Park.',
      { brandId: 'northside-noodle' },
    );

    expect(result.cta).toBe('Order online now!');
    expect(result.creativeGuidelines).toContain('must film in natural lighting.');
    expect(result.provenance.some((p) => p.field === 'cta' && p.source === 'brand_brief')).toBe(true);
  });

  it('indexes repeatedly without creating duplicate records', async () => {
    const { profileRepo, vectorStore } = setup();
    const profile = profileRepo.findById('northside-noodle')!;

    const count1 = await indexBrandProfile(vectorStore, profile);
    const sizeAfterFirst = vectorStore.store.size;
    const count2 = await indexBrandProfile(vectorStore, profile);

    expect(count1).toBe(count2);
    expect(vectorStore.store.size).toBe(sizeAfterFirst);
  });

  it('enforces brand isolation in vector retrieval', async () => {
    const db = createDatabase(':memory:');
    const profileRepo = new ProfileRepository(db);
    const northside = profileRepo.findById('northside-noodle')!;
    const repoWithBoth = new ProfileRepository(db, [northside, OTHER_BRAND]);
    const vectorStore = new InMemoryVectorStore();

    await indexBrandProfile(vectorStore, northside);
    await indexBrandProfile(vectorStore, OTHER_BRAND);

    const results = await vectorStore.query('Secret Sauce', {
      brandId: 'northside-noodle',
      topK: 5,
      minSimilarity: 0.01,
    });
    expect(results.every((r) => r.metadata.brandId === 'northside-noodle')).toBe(true);
    expect(repoWithBoth.findById('other-brand')?.brandName).toBe('Other Brand');
  });

  it('handles vector database failure gracefully by default and throws in strict mode', async () => {
    const { profileRepo } = setup();
    const failingStore: VectorStore = {
      async upsertChunks() {
        throw new VectorStoreError('ChromaDB down');
      },
      async query() {
        throw new VectorStoreError('ChromaDB down');
      },
    };

    const resilient = new SemanticExtractor(failingStore, profileRepo);
    const result = await resilient.extract('4 influencers visit Wicker Park for Reels.');
    expect(result.mechanisms[0].spots).toBe(4);
    expect(result.provenance.some((p) => p.source === 'fallback')).toBe(true);

    const strict = new SemanticExtractor(failingStore, profileRepo, { strictVectorStore: true });
    await expect(strict.extract('4 influencers visit Wicker Park.')).rejects.toThrow('ChromaDB down');
  });

  it('supports fail mode', async () => {
    const { profileRepo, vectorStore } = setup();
    const extractor = new SemanticExtractor(vectorStore, profileRepo);
    await expect(extractor.extract('Any brief', { mode: 'fail' })).rejects.toThrow(
      'Simulated extraction failure',
    );
  });
});
