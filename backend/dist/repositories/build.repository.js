export class BuildRepository {
    db;
    constructor(db) {
        this.db = db;
    }
    create(build) {
        const stmt = this.db.prepare(`
      INSERT INTO builds (id, brand_id, brief, status, idempotency_key, error, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
        stmt.run(build.id, build.brandId, build.brief, build.status, build.idempotencyKey, build.error, build.createdAt, build.updatedAt);
    }
    findById(id) {
        const stmt = this.db.prepare(`SELECT * FROM builds WHERE id = ?`);
        const row = stmt.get(id);
        return row ? this.mapRow(row) : null;
    }
    findByIdempotencyKey(key) {
        const stmt = this.db.prepare(`SELECT * FROM builds WHERE idempotency_key = ?`);
        const row = stmt.get(key);
        return row ? this.mapRow(row) : null;
    }
    updateStatus(id, status, updatedAt, error = null) {
        const stmt = this.db.prepare(`
      UPDATE builds SET status = ?, error = ?, updated_at = ? WHERE id = ?
    `);
        stmt.run(status, error, updatedAt, id);
    }
    mapRow(row) {
        return {
            id: row.id,
            brandId: row.brand_id,
            brief: row.brief,
            status: row.status,
            idempotencyKey: row.idempotency_key,
            error: row.error,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
        };
    }
}
