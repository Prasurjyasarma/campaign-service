import type { DatabaseSync } from 'node:sqlite';
import type { CampaignDraft, LaunchedCampaign } from '../models/campaign.types.js';

interface CampaignRow {
  id: string;
  draft_id: string;
  brand_id: string;
  snapshot_json: string;
  launched_at: string;
}

export class CampaignRepository {
  constructor(private readonly db: DatabaseSync) {}

  create(campaign: LaunchedCampaign): void {
    const stmt = this.db.prepare(`
      INSERT INTO campaigns (id, draft_id, brand_id, snapshot_json, launched_at)
      VALUES (?, ?, ?, ?, ?)
    `);
    stmt.run(
      campaign.id,
      campaign.draftId,
      campaign.brandId,
      JSON.stringify(campaign.campaignSnapshot),
      campaign.launchedAt,
    );
  }

  findById(id: string): LaunchedCampaign | null {
    const stmt = this.db.prepare(`SELECT * FROM campaigns WHERE id = ?`);
    const row = stmt.get(id) as CampaignRow | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByDraftId(draftId: string): LaunchedCampaign | null {
    const stmt = this.db.prepare(`SELECT * FROM campaigns WHERE draft_id = ?`);
    const row = stmt.get(draftId) as CampaignRow | undefined;
    return row ? this.mapRow(row) : null;
  }

  findAll(): LaunchedCampaign[] {
    const stmt = this.db.prepare(`SELECT * FROM campaigns ORDER BY launched_at DESC`);
    const rows = stmt.all() as unknown as CampaignRow[];
    return rows.map((r) => this.mapRow(r));
  }

  getLaunchedReservedForMonth(brandId: string, campaignMonth: string): number {
    const stmt = this.db.prepare(`SELECT * FROM campaigns WHERE brand_id = ?`);
    const rows = stmt.all(brandId) as unknown as CampaignRow[];
    return rows
      .map((r) => this.mapRow(r))
      .filter((c) => c.campaignSnapshot.campaignMonth === campaignMonth)
      .reduce((sum, c) => sum + (c.campaignSnapshot.budgetCalculation?.maxReserved ?? 0), 0);
  }

  private mapRow(row: CampaignRow): LaunchedCampaign {
    return {
      id: row.id,
      draftId: row.draft_id,
      brandId: row.brand_id,
      campaignSnapshot: JSON.parse(row.snapshot_json) as CampaignDraft,
      launchedAt: row.launched_at,
    };
  }
}
