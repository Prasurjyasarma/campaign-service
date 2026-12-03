import type { DatabaseSync } from 'node:sqlite';
import type { CampaignDraft, DraftStatus } from '../models/campaign.types.js';

interface DraftRow {
  id: string;
  build_id: string;
  brand_id: string;
  data_json: string;
  status: DraftStatus;
  created_at: string;
  updated_at: string;
}

export class DraftRepository {
  constructor(private readonly db: DatabaseSync) {}

  deleteById(id: string): void {
    this.db.prepare('DELETE FROM drafts WHERE id = ?').run(id);
  }

  saveMany(drafts: CampaignDraft[]): void {
    const stmt = this.db.prepare(`
      INSERT INTO drafts (id, build_id, brand_id, data_json, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    for (const draft of drafts) {
      stmt.run(
        draft.id,
        draft.buildId,
        draft.brandId,
        JSON.stringify(draft),
        draft.status,
        draft.createdAt,
        draft.updatedAt,
      );
    }
  }

  findById(id: string): CampaignDraft | null {
    const stmt = this.db.prepare(`SELECT * FROM drafts WHERE id = ?`);
    const row = stmt.get(id) as DraftRow | undefined;
    return row ? (JSON.parse(row.data_json) as CampaignDraft) : null;
  }

  findByBuildId(buildId: string): CampaignDraft[] {
    const stmt = this.db.prepare(`SELECT * FROM drafts WHERE build_id = ? ORDER BY created_at ASC`);
    const rows = stmt.all(buildId) as unknown as DraftRow[];
    return rows.map((r) => JSON.parse(r.data_json) as CampaignDraft);
  }

  update(draft: CampaignDraft): void {
    const stmt = this.db.prepare(`
      UPDATE drafts SET data_json = ?, status = ?, updated_at = ? WHERE id = ?
    `);
    stmt.run(JSON.stringify(draft), draft.status, draft.updatedAt, draft.id);
  }
}
