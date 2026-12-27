import { Request } from 'express';
import { query } from '../db/index.js';

export interface AuditInput {
  req?: Request;
  userId?: number | null;
  username?: string | null;
  role?: string | null;
  action: string;
  entityType: string;
  entityId?: number | null;
  summary: string;
  metadata?: Record<string, unknown>;
}

export async function logAudit(input: AuditInput): Promise<void> {
  try {
    const userId = input.userId ?? input.req?.user?.id ?? null;
    const username = input.username ?? input.req?.user?.username ?? null;
    const role = input.role ?? input.req?.user?.role ?? null;
    const ip =
      input.req?.headers['x-forwarded-for']?.toString().split(',')[0]?.trim() ||
      input.req?.socket?.remoteAddress ||
      null;

    await query(
      `INSERT INTO audit_logs (user_id, username, role, action, entity_type, entity_id, summary, metadata_json, ip_address)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9)`,
      [
        userId,
        username,
        role,
        input.action,
        input.entityType,
        input.entityId ?? null,
        input.summary,
        input.metadata ? JSON.stringify(input.metadata) : null,
        ip,
      ]
    );
  } catch (err) {
    console.warn('[Audit] Failed to write audit log:', err);
  }
}
