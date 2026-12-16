import {
  canonicalJson,
  deriveAuditKey,
  sealAuditRecord,
  sealsEqual,
  toJsonData,
  type SealableAuditRecord,
} from './audit-integrity.js';

const key = deriveAuditKey('k'.repeat(32));
const record: SealableAuditRecord = {
  id: '6f1d8a43-0000-4000-8000-000000000001',
  action: 'user.updated',
  actorId: null,
  targetType: 'user',
  targetId: 'u1',
  ip: '10.0.0.1',
  userAgent: 'vitest',
  requestId: 'req-1',
  metadata: { changedFields: ['fullName'], nested: { b: 1, a: 2 } },
  createdAt: new Date('2026-12-16T01:02:03.456Z'),
};

describe('audit integrity', () => {
  it('serializes objects with sorted keys at every level', () => {
    expect(canonicalJson({ b: 1, a: { d: [1, { z: true, y: null }], c: 'x' } })).toBe(
      '{"a":{"c":"x","d":[1,{"y":null,"z":true}]},"b":1}',
    );
  });

  it('gives the same seal after a jsonb round trip (key order, dates, undefined)', () => {
    const stored = toJsonData({ when: new Date('2026-01-01T00:00:00Z'), skip: undefined, b: 1 });
    const roundTrip = JSON.parse(
      JSON.stringify({ b: 1, when: '2026-01-01T00:00:00.000Z' }),
    ) as Record<string, unknown>;

    expect(sealAuditRecord(key, null, { ...record, metadata: stored })).toBe(
      sealAuditRecord(key, null, { ...record, metadata: roundTrip }),
    );
  });

  it('changes when any field, the previous seal or the key changes', () => {
    const seal = sealAuditRecord(key, 'a'.repeat(64), record);

    expect(seal).toMatch(/^[0-9a-f]{64}$/);
    expect(sealAuditRecord(key, 'b'.repeat(64), record)).not.toBe(seal);
    expect(sealAuditRecord(key, 'a'.repeat(64), { ...record, ip: '10.0.0.2' })).not.toBe(seal);
    expect(
      sealAuditRecord(key, 'a'.repeat(64), { ...record, metadata: { changedFields: [] } }),
    ).not.toBe(seal);
    expect(sealAuditRecord(deriveAuditKey('o'.repeat(32)), 'a'.repeat(64), record)).not.toBe(seal);
  });

  it('compares seals in constant time and rejects malformed values', () => {
    const seal = sealAuditRecord(key, null, record);
    expect(sealsEqual(seal, seal)).toBe(true);
    expect(sealsEqual(seal, sealAuditRecord(key, 'x', record))).toBe(false);
    expect(sealsEqual(seal, '')).toBe(false);
    expect(sealsEqual(seal, seal.slice(2))).toBe(false);
  });
});
