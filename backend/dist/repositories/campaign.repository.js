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
