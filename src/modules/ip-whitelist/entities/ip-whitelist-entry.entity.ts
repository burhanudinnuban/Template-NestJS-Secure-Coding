import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../../../common/entities/base.entity.js';

/**
 * An address or network allowed to call the API, managed by administrators at runtime.
 * It is added ON TOP of the master list from the environment (IP_WHITELIST_MASTER),
 * which is always allowed and never stored here.
 */
@Entity({ name: 'ip_whitelist_entries' })
@Index('UQ_ip_whitelist_entries_cidr', ['cidr'], { unique: true })
export class IpWhitelistEntry extends AppBaseEntity {
  /**
   * Canonical network, e.g. `10.20.0.0/16` or `203.0.113.7/32`. The PostgreSQL `cidr` type
   * validates it again (host bits zero) and compares values semantically for uniqueness.
   */
  @Column({ type: 'cidr' })
  cidr: string;

  /** Who/what uses the address, e.g. "Kantor pusat" or "Server partner X". */
  @Column({ type: 'varchar', length: 100 })
  label: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  description: string | null;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;

  /** Temporary access: the entry stops matching at this time. Null = no expiry. */
  @Column({ name: 'expires_at', type: 'timestamptz', nullable: true })
  expiresAt: Date | null;
}
