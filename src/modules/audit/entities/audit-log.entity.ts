import {
  Column,
  CreateDateColumn,
  Entity,
  Generated,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

/**
 * Append-only audit trail. Rows are never updated or deleted: the database refuses it (trigger)
 * and every row is sealed in an HMAC chain (see `audit-integrity.ts`).
 * No foreign key to `users`: the trail must survive user deletion.
 */
@Entity({ name: 'audit_logs' })
@Index('IDX_audit_logs_target', ['targetType', 'targetId'])
export class AuditLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Position in the integrity chain (records are sealed in this order). bigint -> string. */
  @Index('UQ_audit_logs_seq', { unique: true })
  @Column({ type: 'bigint' })
  @Generated('increment')
  seq: string;

  @Index('IDX_audit_logs_action')
  @Column({ type: 'varchar', length: 64 })
  action: string;

  @Index('IDX_audit_logs_actor_id')
  @Column({ name: 'actor_id', type: 'uuid', nullable: true })
  actorId: string | null;

  @Column({ name: 'target_type', type: 'varchar', length: 64, nullable: true })
  targetType: string | null;

  @Column({ name: 'target_id', type: 'varchar', length: 64, nullable: true })
  targetId: string | null;

  @Column({ type: 'varchar', length: 45, nullable: true })
  ip: string | null;

  @Column({ name: 'user_agent', type: 'varchar', length: 255, nullable: true })
  userAgent: string | null;

  @Column({ name: 'request_id', type: 'varchar', length: 64, nullable: true })
  requestId: string | null;

  /** Extra context. NEVER store passwords, tokens or other secrets here. */
  @Column({ type: 'jsonb', default: {} })
  metadata: Record<string, unknown>;

  @Index('IDX_audit_logs_created_at')
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  /** Seal of the previous sealed record (`null` for the first one). */
  @Column({ name: 'prev_hash', type: 'varchar', length: 64, nullable: true })
  prevHash: string | null;

  /** HMAC seal of this record. `null`: written before sealing existed (or by an older release). */
  @Column({ type: 'varchar', length: 64, nullable: true })
  hash: string | null;
}
