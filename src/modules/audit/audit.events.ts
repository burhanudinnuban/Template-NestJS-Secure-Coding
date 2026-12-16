import type { AuditEntry } from './audit.service.js';

/** Emitted after an audit record was stored (the security warning detector listens). */
export const AuditEvents = {
  RECORDED: 'audit.recorded',
} as const;

export class AuditRecordedEvent {
  constructor(
    readonly entry: AuditEntry,
    readonly recordedAt: Date,
  ) {}
}
