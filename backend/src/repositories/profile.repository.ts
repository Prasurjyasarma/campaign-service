import type { DatabaseSync } from 'node:sqlite';
import type { BrandProfile } from '../models/campaign.types.js';

export const DEFAULT_NORTHSIDE_PROFILE: BrandProfile = {
  brandId: 'northside-noodle',
  brandName: 'Northside Noodle',
  timezone: 'America/Chicago',
  enabledCampaignTypes: ['in_store', 'ship_to_home'],
  locations: [
    {
      id: 'loc_wicker',
      name: 'Wicker Park',
      openingHours: {
        mon: ['11:00-21:00'],
        tue: ['11:00-21:00'],
        wed: ['11:00-21:00'],
        thu: ['11:00-21:00'],
        fri: ['11:00-23:00'],
        sat: ['11:00-23:00'],
        sun: [],
      },
      closedPeriods: [
        {
          startDate: '2026-12-08',
          endDate: '2026-12-14',
          reason: 'Closed for renovation',
        },
      ],
    },
    {
      id: 'loc_logan',
      name: 'Logan Square',
      openingHours: {
      },
    },
  ],
  products: [
    {
      id: 'prod-chili-crunch-ramen',
      name: 'Chili Crunch Ramen Kit',
      value: 28,
    },
  ],
  monthlyCashBudget: 2000,
  existingCommitments: {
    '2026-11': 900,
    '2026-12': 1300,
  },
  monthlyGoals: {
    adVideos: 12,
    storeVisits: 3,
  },
  defaults: {
    in_store: {
      payPerCreator: 60,
      turnaroundDays: 7,
      deliverable: '1 Reel',
    },
    ship_to_home: {
      payPerCreator: 45,
      turnaroundDays: 14,
      videosPerCreator: 3,
    },
  },
  completionRate: 0.5,
  maxSpotsPerCampaign: 6,
};

interface BrandProfileRow {
  brand_id: string;
  data_json: string;
}

export class ProfileRepository {
  constructor(
    private readonly db: DatabaseSync,
    initialProfiles?: BrandProfile[],
  ) {
    const profilesToSeed = initialProfiles ?? [DEFAULT_NORTHSIDE_PROFILE];
    const now = new Date().toISOString();
    const stmt = this.db.prepare(`
      INSERT OR IGNORE INTO brand_profiles (brand_id, data_json, created_at, updated_at)
      VALUES (?, ?, ?, ?)
    `);

    for (const profile of profilesToSeed) {
      stmt.run(profile.brandId, JSON.stringify(profile), now, now);
    }
  }

  findById(brandId: string): BrandProfile | null {
    const stmt = this.db.prepare(`SELECT brand_id, data_json FROM brand_profiles WHERE brand_id = ?`);
    const row = stmt.get(brandId) as BrandProfileRow | undefined;
    return row ? (JSON.parse(row.data_json) as BrandProfile) : null;
  }

  upsert(profile: BrandProfile): BrandProfile {
    const now = new Date().toISOString();
    const stmt = this.db.prepare(`
      INSERT INTO brand_profiles (brand_id, data_json, created_at, updated_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(brand_id) DO UPDATE SET
        data_json = excluded.data_json,
        updated_at = excluded.updated_at
    `);
    stmt.run(profile.brandId, JSON.stringify(profile), now, now);
    return profile;
  }
}
