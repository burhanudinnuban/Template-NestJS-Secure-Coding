import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';

/**
 * Tamper evidence for the audit trail (ISO 27001 A.8.15, OWASP A09).
 *
 * Every record is sealed with HMAC-SHA256(key, previousHash + record). Changing, removing or
 * re-ordering a record breaks the chain from that point on, and without the key nobody can
 * compute valid seals for forged records — not even someone with write access to the database.
 *
 * The database additionally refuses UPDATE / DELETE / TRUNCATE on `audit_logs` (trigger).
 */

/** The fields covered by the seal (everything except the chain columns themselves). */
export interface SealableAuditRecord {
  id: string;
  action: string;
  actorId: string | null;
  targetType: string | null;
  targetId: string | null;
  ip: string | null;
  userAgent: string | null;
  requestId: string | null;
  metadata: Record<string, unknown>;
  createdAt: Date;
}

/** A dedicated key, so the configured secret itself is never used as an HMAC key. */
export function deriveAuditKey(keyMaterial: string): Buffer {
  return Buffer.from(hkdfSync('sha256', keyMaterial, '', 'audit:chain:v1', 32));
}

/**
 * Plain JSON data, exactly as PostgreSQL `jsonb` will give it back (dates become strings,
 * `undefined` disappears). Sealing this value makes the seal verifiable after a round trip.
 */
export function toJsonData(value: Record<string, unknown> | undefined): Record<string, unknown> {
  return JSON.parse(JSON.stringify(value ?? {})) as Record<string, unknown>;
}

/** JSON with sorted object keys: the same data always gives the same text. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    // `undefined` (and functions) have no JSON form.
    return value === undefined ? 'null' : JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  const entries = Object.entries(value)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(',')}}`;
}

export function sealAuditRecord(
  key: Buffer,
  previousHash: string | null,
  record: SealableAuditRecord,
): string {
  const payload = canonicalJson({
    id: record.id,
    action: record.action,
    actorId: record.actorId,
    targetType: record.targetType,
    targetId: record.targetId,
    ip: record.ip,
    userAgent: record.userAgent,
    requestId: record.requestId,
    metadata: record.metadata,
    createdAt: record.createdAt.toISOString(),
  });
  return createHmac('sha256', key)
    .update(`${previousHash ?? ''}\n${payload}`)
    .digest('hex');
}

/** Constant-time comparison of two hex seals. */
export function sealsEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, 'hex');
  const right = Buffer.from(b, 'hex');
  return left.length === right.length && left.length > 0 && timingSafeEqual(left, right);
}
