import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/**
 * One row per API request, for the traffic dashboard. Written in batches, never updated,
 * deleted after ANALYTICS_RETENTION_DAYS (the IP address is personal data).
 *
 * `route` is the route TEMPLATE (`/api/v1/users/:id`), never the raw URL: no ids, no query
 * strings, bounded cardinality.
 */
@Entity({ name: 'api_request_logs' })
export class ApiRequestLog {
  /** bigint -> string */
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id: string;

  @Index('IDX_api_request_logs_created_at')
  @Column({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'varchar', length: 10 })
  method: string;

  @Column({ type: 'varchar', length: 200 })
  route: string;

  @Column({ name: 'status_code', type: 'smallint' })
  statusCode: number;

  @Column({ name: 'duration_ms', type: 'integer' })
  durationMs: number;

  @Column({ name: 'user_id', type: 'uuid', nullable: true })
  userId: string | null;

  @Column({ type: 'varchar', length: 45, nullable: true })
  ip: string | null;

  @Column({ name: 'request_id', type: 'varchar', length: 64, nullable: true })
  requestId: string | null;

  /** Stable error code of a failed request (`AUTH_INVALID_CREDENTIALS`, `IP_NOT_ALLOWED`...). */
  @Column({ name: 'error_code', type: 'varchar', length: 64, nullable: true })
  errorCode: string | null;
}
