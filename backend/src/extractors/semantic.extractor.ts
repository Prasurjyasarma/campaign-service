import type {
  BrandProfile,
  CampaignType,
  CreatorType,
  ExtractedCampaignMechanism,
  ExtractionResult,
  ProvenanceEntry,
} from '../models/campaign.types.js';
import type { ProfileRepository } from '../repositories/profile.repository.js';
import type { RetrievedChunk, VectorStore } from '../services/vector-store.service.js';
import type { BriefExtractor, ExtractionOptions } from './extractor.interface.js';

const NUMBER_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  fifteen: 15,
  twenty: 20,
};

const CREATOR_NOUNS = '(?:influencers?|creators?|food\\s+bloggers?|bloggers?|ugc\\s+creators?)';

const DELIVERABLE_PATTERNS: Array<{ regex: RegExp; label: string }> = [
  { regex: /\binstagram\s+reels?\b/i, label: 'Instagram Reel' },
  { regex: /\breels?\b/i, label: 'Instagram Reel' },
  { regex: /\btiktoks?(?:\s+videos?)?\b/i, label: 'TikTok Video' },
  { regex: /\byoutube\s+shorts?\b/i, label: 'YouTube Short' },
  { regex: /\binstagram\s+stor(?:y|ies)\b/i, label: 'Instagram Story' },
];

const MONTHS: Record<string, string> = {
  january: '01',
  jan: '01',
  february: '02',
  feb: '02',
  march: '03',
  mar: '03',
  april: '04',
  apr: '04',
  may: '05',
  june: '06',
  jun: '06',
  july: '07',
  jul: '07',
  august: '08',
  aug: '08',
  september: '09',
  sep: '09',
  sept: '09',
  october: '10',
  oct: '10',
  november: '11',
  nov: '11',
  december: '12',
  dec: '12',
};

export interface SemanticExtractorConfig {
  topK?: number;
  minSimilarity?: number;
  defaultSlowDelayMs?: number;
  strictVectorStore?: boolean;
}

export class SemanticExtractor implements BriefExtractor {
  private readonly topK: number;
  private readonly minSimilarity: number;
  private readonly defaultSlowDelayMs: number;
  private readonly strictVectorStore: boolean;

  constructor(
    private readonly vectorStore: VectorStore,
    private readonly profileRepo: ProfileRepository,
    config: SemanticExtractorConfig = {},
  ) {
    this.topK = config.topK ?? 5;
    this.minSimilarity = config.minSimilarity ?? 0.25;
    this.defaultSlowDelayMs = config.defaultSlowDelayMs ?? 5000;
    this.strictVectorStore = config.strictVectorStore ?? false;
  }

  async extract(brief: string, options?: ExtractionOptions): Promise<ExtractionResult> {
    const mode = options?.mode ?? 'normal';

    if (mode === 'slow') {
      const delay = options?.delayMs ?? this.defaultSlowDelayMs;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }

    if (mode === 'fail') {
      throw new Error('Simulated extraction failure');
    }

    const brandId = options?.brandId ?? 'northside-noodle';
    const profile = this.profileRepo.findById(brandId);
    const brandName = profile?.brandName ?? 'Northside Noodle';

    const provenance: ProvenanceEntry[] = [];
    let retrievedChunks: RetrievedChunk[] = [];

    try {
      retrievedChunks = await this.vectorStore.query(brief, {
        brandId,
        topK: this.topK,
        minSimilarity: this.minSimilarity,
      });
      if (retrievedChunks.length > 0) {
        provenance.push({
          field: 'semanticContext',
          source: 'chromadb',
          detail: `Retrieved ${retrievedChunks.length} knowledge chunk(s) for brand "${brandId}".`,
        });
      }
    } catch (err) {
      if (this.strictVectorStore) {
        throw err;
      }
      provenance.push({
        field: 'semanticContext',
        source: 'fallback',
        detail: err instanceof Error ? err.message : 'Vector store unavailable; used explicit brief parsing only.',
      });
    }

    const briefBudget = this.extractBudget(brief, provenance);
    const { eventDate, campaignMonth, campaignStartDate, campaignEndDate } = this.extractDates(
      brief,
      provenance,
    );
    const creativeGuidelines = this.extractGuidelines(brief, retrievedChunks, provenance);
    const cta = this.extractCta(brief, retrievedChunks, provenance);
    const mechanisms = this.extractMechanisms(brief, profile ?? undefined, retrievedChunks);

    return {
      brandName,
      campaignMonth,
      campaignStartDate,
      campaignEndDate,
      eventDate,
      briefBudget,
      creativeGuidelines,
      cta,
      mechanisms,
      provenance,
    };
  }

  private extractBudget(brief: string, provenance: ProvenanceEntry[]): number | undefined {
    const match = brief.match(/\$\s*([\d,]+(?:\.\d{1,2})?)/);
    if (!match) return undefined;
    const value = Number(match[1].replace(/,/g, ''));
    if (!Number.isFinite(value) || value <= 0) return undefined;
    provenance.push({
      field: 'briefBudget',
      source: 'brand_brief',
      detail: match[0],
    });
    return value;
  }

  private extractDates(
    brief: string,
    provenance: ProvenanceEntry[],
  ): {
    eventDate?: string;
    campaignMonth?: string;
    campaignStartDate?: string;
    campaignEndDate?: string;
  } {
    const monthMap: Record<string, string> = {
      jan: '01', january: '01', feb: '02', february: '02', mar: '03', march: '03',
      apr: '04', april: '04', may: '05', jun: '06', june: '06',
      jul: '07', july: '07', aug: '08', august: '08', sep: '09', sept: '09', september: '09',
      oct: '10', october: '10', nov: '11', november: '11', dec: '12', december: '12',
    };

    const defaultYear = String(new Date().getUTCFullYear());

    let campaignStartDate: string | undefined;
    let campaignEndDate: string | undefined;

    // Pattern 1: "December 1 to December 11, 2026" or "Dec 1 - Dec 11, 2026"
    const fullRangeMatch = brief.match(
      /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?\s*(?:to|through|–|-)\s*(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s*(\d{4}))?/i,
    );
    // Pattern 2: "December 1 to 11, 2026" or "Dec 1-11, 2026"
    const shortRangeMatch = !fullRangeMatch
      ? brief.match(
          /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?\s*(?:to|through|–|-)\s*(\d{1,2})(?:st|nd|rd|th)?(?:,?\s*(\d{4}))?/i,
        )
      : null;
    // Pattern 3: "2026-12-01 to 2026-12-11"
    const isoRangeMatch =
      !fullRangeMatch && !shortRangeMatch
        ? brief.match(/\b(\d{4}-\d{2}-\d{2})\s*(?:to|through|–|-)\s*(\d{4}-\d{2}-\d{2})\b/i)
        : null;

    if (fullRangeMatch) {
      const m1 = monthMap[fullRangeMatch[1].toLowerCase()];
      const d1 = fullRangeMatch[2].padStart(2, '0');
      const m2 = monthMap[fullRangeMatch[3].toLowerCase()];
      const d2 = fullRangeMatch[4].padStart(2, '0');
      const yr = fullRangeMatch[5] ?? defaultYear;
      campaignStartDate = `${yr}-${m1}-${d1}`;
      campaignEndDate = `${yr}-${m2}-${d2}`;
    } else if (shortRangeMatch) {
      const m = monthMap[shortRangeMatch[1].toLowerCase()];
      const d1 = shortRangeMatch[2].padStart(2, '0');
      const d2 = shortRangeMatch[3].padStart(2, '0');
      const yr = shortRangeMatch[4] ?? defaultYear;
      campaignStartDate = `${yr}-${m}-${d1}`;
      campaignEndDate = `${yr}-${m}-${d2}`;
    } else if (isoRangeMatch) {
      campaignStartDate = isoRangeMatch[1];
      campaignEndDate = isoRangeMatch[2];
    }

    if (campaignStartDate && campaignEndDate) {
      provenance.push({
        field: 'campaignDates',
        source: 'brand_brief',
        detail: `${campaignStartDate} to ${campaignEndDate}`,
      });
    }
    const isoMatch = brief.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
    if (isoMatch) {
      const eventDate = isoMatch[1];
      provenance.push({
        field: 'eventDate',
        source: 'brand_brief',
        detail: eventDate,
      });
      return { eventDate, campaignMonth: eventDate.slice(0, 7), campaignStartDate, campaignEndDate };
    }

    const now = new Date();
    const currentYear = now.getUTCFullYear();
    const currentMonth = now.getUTCMonth() + 1;
    const resolveYear = (month: string, explicitYear?: string): string => {
      if (explicitYear) return explicitYear;
      const m = Number(month);
      return String(currentMonth - m >= 6 ? currentYear + 1 : currentYear);
    };

    const monthOnlyMatch = brief.match(
      /\b(?:in|for|during|this|next)\s+(january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sep|sept|october|oct|november|nov|december|dec)(?:\s+(20\d{2}))?\b/i,
    );
    let explicitCampaignMonth: string | undefined;
    if (monthOnlyMatch) {
      const month = MONTHS[monthOnlyMatch[1].toLowerCase()];
      const resolvedYear = resolveYear(month, monthOnlyMatch[2]);
      explicitCampaignMonth = `${resolvedYear}-${month}`;
      provenance.push({
        field: 'campaignMonth',
        source: 'brand_brief',
        detail: monthOnlyMatch[0].trim(),
      });
    }

    const monthDayMatch = brief.match(
      /\b(january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sep|sept|october|oct|november|nov|december|dec)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s*(20\d{2}))?\b/i,
    );
    if (monthDayMatch) {
      const month = MONTHS[monthDayMatch[1].toLowerCase()];
      const day = monthDayMatch[2].padStart(2, '0');
      const resolvedYear = resolveYear(month, monthDayMatch[3]);
      const eventDate = `${resolvedYear}-${month}-${day}`;
      provenance.push({
        field: 'eventDate',
        source: 'brand_brief',
        detail: monthDayMatch[0],
      });
      return {
        eventDate,
        campaignMonth: explicitCampaignMonth ?? `${resolvedYear}-${month}`,
        campaignStartDate,
        campaignEndDate,
      };
    }

    if (explicitCampaignMonth) {
      return {
        campaignMonth: explicitCampaignMonth ?? campaignStartDate?.slice(0, 7),
        campaignStartDate,
        campaignEndDate,
      };
    }

    return {};
  }

  private extractGuidelines(
    brief: string,
    chunks: RetrievedChunk[],
    provenance: ProvenanceEntry[],
  ): string[] {
    const guidelines: string[] = [];
    const explicitMatches = brief.match(/(?:guideline|must|do not|don't|avoid|show)\s+[^.!?]+[.!?]?/gi);
    if (explicitMatches) {
      for (const m of explicitMatches) {
        const cleaned = m.trim();
        if (cleaned.length > 5 && !guidelines.includes(cleaned)) {
          guidelines.push(cleaned);
          provenance.push({
            field: 'creativeGuidelines',
            source: 'brand_brief',
            detail: cleaned,
          });
        }
      }
    }

    if (guidelines.length === 0) {
      for (const chunk of chunks) {
        if (chunk.metadata.category === 'creative_guideline' && typeof chunk.metadata.guideline === 'string') {
          if (!guidelines.includes(chunk.metadata.guideline)) {
            guidelines.push(chunk.metadata.guideline);
            provenance.push({
              field: 'creativeGuidelines',
              source: 'vector_knowledge',
              detail: chunk.metadata.guideline,
            });
          }
        }
      }
    }

    return guidelines;
  }

  private extractCta(
    brief: string,
    chunks: RetrievedChunk[],
    provenance: ProvenanceEntry[],
  ): string {
    const ctaMatch =
      brief.match(/(?:cta|call to action)\s*[:\-]\s*([^.!?\n]+[.!?]?)/i) ??
      brief.match(/(?:mention(?:\s+it)?(?:\s+at\s+the\s+end\s+of\s+every\s+video)?|closing\s+line)\s*[:\-–—]?\s*["“]([^"”]+)["”]/i) ??
      brief.match(/["“]([^"”]{10,})["”]/);
    if (ctaMatch) {
      const cta = ctaMatch[1].trim();
      provenance.push({
        field: 'cta',
        source: 'brand_brief',
        detail: cta,
      });
      return cta;
    }

    const ctaChunk = chunks.find(
      (c) => c.metadata.category === 'cta' && typeof c.metadata.cta === 'string',
    );
    if (ctaChunk && typeof ctaChunk.metadata.cta === 'string') {
      provenance.push({
        field: 'cta',
        source: 'vector_knowledge',
        detail: ctaChunk.metadata.cta,
      });
      return ctaChunk.metadata.cta;
    }

    return '';
  }

  private extractMechanisms(
    brief: string,
    profile: BrandProfile | undefined,
    chunks: RetrievedChunk[],
  ): ExtractedCampaignMechanism[] {
    const hasInStore =
      /\b(in[- ]store|visit|shop|store|dine|restaurant)\b/i.test(brief) ||
      Boolean(this.findLocationName(brief, profile, chunks));
    const hasShipToHome = /\b(ship[- ]to[- ]home|ship|at home|mail|kit|send)\b/i.test(brief);

    const types: CampaignType[] = [];
    if (hasInStore) types.push('in_store');
    if (hasShipToHome) types.push('ship_to_home');
    if (types.length === 0) {
      const hasCampaignSignal =
        /\b(creators?|influencers?|ugc|food\s+bloggers?|bloggers?|reels?|tiktoks?|youtube\s+shorts?|stor(?:y|ies)|videos?|budget)\b/i.test(
          brief,
        ) || /\$\s*\d/.test(brief);
      if (!hasCampaignSignal) {
        return [];
      }
      types.push(profile?.enabledCampaignTypes[0] ?? 'in_store');
    }

    return types.map((campaignType) => this.extractSingleMechanism(brief, campaignType, profile, chunks));
  }

  private extractSingleMechanism(
    brief: string,
    campaignType: CampaignType,
    profile: BrandProfile | undefined,
    chunks: RetrievedChunk[],
  ): ExtractedCampaignMechanism {
    const provenance: ProvenanceEntry[] = [
      {
        field: 'campaignType',
        source: 'brand_brief',
        detail: `Detected ${campaignType} from brief`,
      },
    ];

    const creatorType = this.extractCreatorType(brief, campaignType, provenance);
    const { spots, spotsPhrase } = this.extractSpots(brief, campaignType, creatorType, provenance);
    const deliverable = this.extractDeliverable(brief, campaignType, creatorType, provenance);
    const locationName =
      campaignType === 'in_store' ? this.findLocationName(brief, profile, chunks, provenance) : undefined;
    const productName =
      campaignType === 'ship_to_home' ? this.findProductName(brief, profile, chunks, provenance) : undefined;

    return {
      campaignType,
      creatorType,
      locationName,
      productName,
      deliverable,
      spots,
      spotsPhrase,
      provenance,
    };
  }

  private extractCreatorType(
    brief: string,
    campaignType: CampaignType,
    provenance: ProvenanceEntry[],
  ): CreatorType {
    if (/\bugc\b/i.test(brief)) {
      provenance.push({ field: 'creatorType', source: 'brand_brief', detail: 'ugc' });
      return 'ugc';
    }
    if (/\b(influencers?|food\s+bloggers?|bloggers?)\b/i.test(brief)) {
      provenance.push({ field: 'creatorType', source: 'brand_brief', detail: 'influencer' });
      return 'influencer';
    }
    return campaignType === 'ship_to_home' ? 'ugc' : 'influencer';
  }

  private extractSpots(
    brief: string,
    campaignType: CampaignType,
    creatorType: CreatorType,
    provenance: ProvenanceEntry[],
  ): { spots: number | null; spotsPhrase?: string } {
    const numberWordsPattern = Object.keys(NUMBER_WORDS).join('|');
    const inStoreRolePattern =
      '(?:in[\\s-]store(?:\\s+(?:creators?|influencers?))?|influencers?|food\\s+bloggers?|bloggers?)';
    const shipToHomeRolePattern =
      '(?:ugc(?:\\s+creators?)?|ship[\\s-]to[\\s-]home(?:\\s+creators?)?)';

    const rolePattern =
      campaignType === 'ship_to_home' ? shipToHomeRolePattern : inStoreRolePattern;
    const otherRolePattern =
      campaignType === 'ship_to_home' ? inStoreRolePattern : shipToHomeRolePattern;

    const scopedMatch = brief.match(
      new RegExp(`\\b(\\d+|${numberWordsPattern})\\s+${rolePattern}\\b`, 'i'),
    );
    if (scopedMatch) {
      const raw = scopedMatch[1].toLowerCase();
      const spots = /^\d+$/.test(raw) ? Number(raw) : NUMBER_WORDS[raw];
      provenance.push({ field: 'spots', source: 'brand_brief', detail: scopedMatch[0] });
      return { spots, spotsPhrase: scopedMatch[0] };
    }

    const otherScopedMatch = brief.match(
      new RegExp(`\\b(\\d+|${numberWordsPattern})\\s+${otherRolePattern}\\b`, 'i'),
    );
    if (otherScopedMatch) {
      provenance.push({
        field: 'spots',
        source: 'brand_brief',
        detail: `No count specified for ${campaignType} (other mechanism specified: ${otherScopedMatch[0]})`,
      });
      return { spots: 0 };
    }

    const digitRegex = new RegExp(`\\b(\\d+)\\s+${CREATOR_NOUNS}\\b`, 'i');
    const digitMatch = brief.match(digitRegex);
    if (digitMatch) {
      const spots = Number(digitMatch[1]);
      provenance.push({ field: 'spots', source: 'brand_brief', detail: digitMatch[0] });
      return { spots, spotsPhrase: digitMatch[0] };
    }

    const wordRegex = new RegExp(
      `\\b(?:a\\s+group\\s+of\\s+)?(${Object.keys(NUMBER_WORDS).join('|')})\\s+${CREATOR_NOUNS}\\b`,
      'i',
    );
    const wordMatch = brief.match(wordRegex);
    if (wordMatch) {
      const spots = NUMBER_WORDS[wordMatch[1].toLowerCase()] ?? null;
      provenance.push({ field: 'spots', source: 'brand_brief', detail: wordMatch[0] });
      return { spots, spotsPhrase: wordMatch[0] };
    }

    const vagueRegex = new RegExp(`\\b(a\\s+few|some|several|multiple)\\s+${CREATOR_NOUNS}\\b`, 'i');
    const vagueMatch = brief.match(vagueRegex);
    if (vagueMatch) {
      provenance.push({
        field: 'spots',
        source: 'brand_brief',
        detail: `${vagueMatch[0]} (no exact count)`,
      });
      return { spots: null, spotsPhrase: vagueMatch[0] };
    }

    return { spots: null };
  }

  private extractDeliverable(
    brief: string,
    campaignType: CampaignType,
    creatorType: CreatorType,
    provenance: ProvenanceEntry[],
  ): string | undefined {
    if (campaignType === 'ship_to_home' && creatorType === 'ugc') {
      const adVideoMatch = brief.match(/\bshort\s+videos?(?:\s+(?:we\s+can\s+)?(?:run|use)\s+(?:as|for)\s+ads)?\b/i);
      if (adVideoMatch) {
        provenance.push({ field: 'deliverable', source: 'brand_brief', detail: adVideoMatch[0] });
        return 'Short-form Video (for Brand Ads)';
      }
    }

    for (const { regex, label } of DELIVERABLE_PATTERNS) {
      const match = brief.match(regex);
      if (match) {
        provenance.push({ field: 'deliverable', source: 'brand_brief', detail: match[0] });
        return label;
      }
    }
    return undefined;
  }

  private findLocationName(
    brief: string,
    profile: BrandProfile | undefined,
    chunks: RetrievedChunk[],
    provenance?: ProvenanceEntry[],
  ): string | undefined {
    const lowerBrief = brief.toLowerCase();
    const matched: string[] = [];

    for (const loc of profile?.locations ?? []) {
      if (lowerBrief.includes(loc.name.toLowerCase()) && !matched.includes(loc.name)) {
        matched.push(loc.name);
        provenance?.push({ field: 'locationName', source: 'brand_brief', detail: loc.name });
      }
    }

    for (const chunk of chunks) {
      const locName = chunk.metadata.locationName;
      if (
        typeof locName === 'string' &&
        lowerBrief.includes(locName.toLowerCase()) &&
        !matched.includes(locName)
      ) {
        matched.push(locName);
        provenance?.push({ field: 'locationName', source: 'brand_brief', detail: locName });
      }
    }

    return matched[0];
  }

  private findProductName(
    brief: string,
    profile: BrandProfile | undefined,
    chunks: RetrievedChunk[],
    provenance?: ProvenanceEntry[],
  ): string | undefined {
    const lowerBrief = brief.toLowerCase();

    for (const product of profile?.products ?? []) {
      if (lowerBrief.includes(product.name.toLowerCase())) {
        provenance?.push({ field: 'productName', source: 'brand_brief', detail: product.name });
        return product.name;
      }
    }

    for (const chunk of chunks) {
      const productName = chunk.metadata.productName;
      if (typeof productName === 'string' && lowerBrief.includes(productName.toLowerCase())) {
        provenance?.push({ field: 'productName', source: 'brand_brief', detail: productName });
        return productName;
      }
    }

    return undefined;
  }
}
