import type { DatabaseSync } from 'node:sqlite';
import type { BuildRecord, BuildStatus } from '../models/campaign.types.js';

interface BuildRow {
  id: string;
  brand_id: string;
  brief: string;
  status: BuildStatus;
  idempotency_key: string | null;
  error: string | null;
  created_at: string;
  updated_at: string;
}

export class BuildRepository {
  constructor(private readonly db: DatabaseSync) {}

  create(build: BuildRecord): void {
    const stmt = this.db.prepare(`
      INSERT INTO builds (id, brand_id, brief, status, idempotency_key, error, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      build.id,
      build.brandId,
      build.brief,
      build.status,
      build.idempotencyKey,
      build.error,
      build.createdAt,
      build.updatedAt,
    );
  }

  findById(id: string): BuildRecord | null {
    const stmt = this.db.prepare(`SELECT * FROM builds WHERE id = ?`);
    const row = stmt.get(id) as BuildRow | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByIdempotencyKey(key: string): BuildRecord | null {
    const stmt = this.db.prepare(`SELECT * FROM builds WHERE idempotency_key = ?`);
    const row = stmt.get(key) as BuildRow | undefined;
    return row ? this.mapRow(row) : null;
  }

  findActiveByBrandAndBrief(brandId: string, brief: string): BuildRecord | null {
    const stmt = this.db.prepare(
      `SELECT * FROM builds WHERE brand_id = ? AND brief = ? AND status != 'failed' ORDER BY created_at DESC LIMIT 1`,
    );
    const row = stmt.get(brandId, brief) as BuildRow | undefined;
    return row ? this.mapRow(row) : null;
  }

  updateStatus(id: string, status: BuildStatus, updatedAt: string, error: string | null = null): void {
    const stmt = this.db.prepare(`
      UPDATE builds SET status = ?, error = ?, updated_at = ? WHERE id = ?
    `);
    stmt.run(status, error, updatedAt, id);
  }

  failStuckBuilds(updatedAt: string, errorMessage: string): number {
    const stmt = this.db.prepare(`
      UPDATE builds SET status = 'failed', error = ?, updated_at = ? WHERE status IN ('processing', 'queued')
    `);
    const result = stmt.run(errorMessage, updatedAt);
    return Number(result.changes ?? 0);
  }

  private mapRow(row: BuildRow): BuildRecord {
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
