export class DraftRepository {
    db;
    constructor(db) {
        this.db = db;
    }
    saveMany(drafts) {
        const stmt = this.db.prepare(`
      INSERT INTO drafts (id, build_id, brand_id, data_json, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
        for (const draft of drafts) {
            stmt.run(draft.id, draft.buildId, draft.brandId, JSON.stringify(draft), draft.status, draft.createdAt, draft.updatedAt);
        }
    }
    findById(id) {
        const stmt = this.db.prepare(`SELECT * FROM drafts WHERE id = ?`);
        const row = stmt.get(id);
        return row ? JSON.parse(row.data_json) : null;
    }
    findByBuildId(buildId) {
        const stmt = this.db.prepare(`SELECT * FROM drafts WHERE build_id = ? ORDER BY created_at ASC`);
        const rows = stmt.all(buildId);
        return rows.map((r) => JSON.parse(r.data_json));
    }
    update(draft) {
        const stmt = this.db.prepare(`
      UPDATE drafts SET data_json = ?, status = ?, updated_at = ? WHERE id = ?
    `);
        stmt.run(JSON.stringify(draft), draft.status, draft.updatedAt, draft.id);
    }
}
