export const DEFAULT_NORTHSIDE_PROFILE = {
    brandId: 'northside-noodle',
    brandName: 'Northside Noodle',
    timezone: 'America/Chicago',
    enabledCampaignTypes: ['in_store', 'ship_to_home'],
    locations: [
        {
            id: 'loc-wicker-park',
            name: 'Wicker Park',
            address: '1420 N Milwaukee Ave, Chicago, IL 60622',
            openingHours: {
                'mon-thu': '11:00-21:00',
                'fri-sun': '11:00-22:00',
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
};
export class ProfileRepository {
    db;
    constructor(db, initialProfiles) {
        this.db = db;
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
    findById(brandId) {
        const stmt = this.db.prepare(`SELECT brand_id, data_json FROM brand_profiles WHERE brand_id = ?`);
        const row = stmt.get(brandId);
        return row ? JSON.parse(row.data_json) : null;
    }
}
