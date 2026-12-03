export class CampaignRepository {
    db;
    constructor(db) {
        this.db = db;
    }
    create(campaign) {
        const stmt = this.db.prepare(`
      INSERT INTO campaigns (id, draft_id, brand_id, snapshot_json, launched_at)
      VALUES (?, ?, ?, ?, ?)
    `);
        stmt.run(campaign.id, campaign.draftId, campaign.brandId, JSON.stringify(campaign.campaignSnapshot), campaign.launchedAt);
    }
    findById(id) {
        const stmt = this.db.prepare(`SELECT * FROM campaigns WHERE id = ?`);
        const row = stmt.get(id);
        return row ? this.mapRow(row) : null;
    }
    findByDraftId(draftId) {
        const stmt = this.db.prepare(`SELECT * FROM campaigns WHERE draft_id = ?`);
        const row = stmt.get(draftId);
        return row ? this.mapRow(row) : null;
    }
    findAll() {
        const stmt = this.db.prepare(`SELECT * FROM campaigns ORDER BY launched_at DESC`);
        const rows = stmt.all();
        return rows.map((r) => this.mapRow(r));
    }
    getLaunchedReservedForMonth(brandId, campaignMonth) {
        const stmt = this.db.prepare(`SELECT * FROM campaigns WHERE brand_id = ?`);
        const rows = stmt.all(brandId);
        return rows
            .map((r) => this.mapRow(r))
            .filter((c) => c.campaignSnapshot.campaignMonth === campaignMonth)
            .reduce((sum, c) => sum + (c.campaignSnapshot.budgetCalculation?.maxReserved ?? 0), 0);
    }
    mapRow(row) {
        return {
            id: row.id,
            draftId: row.draft_id,
            brandId: row.brand_id,
            campaignSnapshot: JSON.parse(row.snapshot_json),
            launchedAt: row.launched_at,
        };
    }
}
