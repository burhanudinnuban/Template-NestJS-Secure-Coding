import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { AppConfig } from '../../../config/configuration.js';
import { ApiRequestLog } from '../entities/api-request-log.entity.js';
import type { ApiRequestRecord } from '../monitoring.types.js';

/** Requests are written in batches: one INSERT per batch instead of one per request. */
const FLUSH_INTERVAL_MS = 2_000;
const BATCH_SIZE = 500;
/** Memory cap if the database is slow or down: newer records are dropped (and counted). */
const MAX_BUFFER = 10_000;
const PURGE_BATCH_SIZE = 5_000;
const MAX_PURGE_BATCHES = 200;

export type TrafficInterval = 'hour' | 'day';

export interface TrafficRange {
  from: Date;
  to: Date;
  /** IANA time zone for the buckets (validated by the DTO). */
  timezone: string;
}

export interface ApiTrafficReport {
  from: Date;
  to: Date;
  interval: TrafficInterval;
  timezone: string;
  overview: {
    total: number;
    serverErrors: number;
    clientErrors: number;
    avgMs: number;
    p95Ms: number;
    uniqueIps: number;
    uniqueUsers: number;
  };
  /** Gap-free: one entry per bucket, local time of `timezone` (`YYYY-MM-DDTHH:mm:ss`). */
  timeseries: {
    bucket: string;
    total: number;
    serverErrors: number;
    clientErrors: number;
    avgMs: number;
  }[];
  endpoints: {
    method: string;
    route: string;
    total: number;
    serverErrors: number;
    clientErrors: number;
    avgMs: number;
    p95Ms: number;
  }[];
  statusCodes: { statusCode: number; total: number }[];
  errorCodes: { errorCode: string; total: number }[];
  topIps: { ip: string; total: number; errors: number; users: number; lastSeenAt: Date }[];
  topUsers: {
    userId: string;
    email: string | null;
    fullName: string | null;
    total: number;
    errors: number;
  }[];
}

/** Up to 2 days: hourly buckets, otherwise daily. */
export function pickInterval(from: Date, to: Date): TrafficInterval {
  return to.getTime() - from.getTime() <= 2 * 24 * 3600 * 1000 ? 'hour' : 'day';
}

const RANGE = `"created_at" >= $1 AND "created_at" < $2`;

/**
 * API traffic analytics: records every request (in batches) and answers the dashboard
 * queries. Everything is aggregated in PostgreSQL; for very high traffic, ship the records
 * to a dedicated analytics store instead (only this class changes).
 */
@Injectable()
export class ApiAnalyticsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ApiAnalyticsService.name);
  private readonly enabled: boolean;
  private readonly retentionDays: number;
  private buffer: ApiRequestRecord[] = [];
  private dropped = 0;
  private flushing: Promise<void> | null = null;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @InjectRepository(ApiRequestLog) private readonly repository: Repository<ApiRequestLog>,
    config: ConfigService<AppConfig, true>,
  ) {
    const analytics = config.get('monitoring.analytics', { infer: true });
    this.enabled = analytics.enabled;
    this.retentionDays = analytics.retentionDays;
  }

  onModuleInit(): void {
    if (this.enabled) {
      this.timer = setInterval(() => void this.flush(), FLUSH_INTERVAL_MS);
      this.timer.unref();
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
    }
    await this.flush();
  }

  /** Called for every finished request. Never throws, never waits for the database. */
  track(record: ApiRequestRecord): void {
    if (!this.enabled) {
      return;
    }
    if (this.buffer.length >= MAX_BUFFER) {
      this.dropped += 1;
      return;
    }
    this.buffer.push(record);
    if (this.buffer.length >= BATCH_SIZE) {
      void this.flush();
    }
  }

  /** Writes the buffered records. Single flight: concurrent calls share one write. */
  flush(): Promise<void> {
    if (this.flushing) {
      return this.flushing;
    }
    if (this.buffer.length === 0) {
      return Promise.resolve();
    }
    const records = this.buffer;
    this.buffer = [];
    this.flushing = this.write(records).finally(() => {
      this.flushing = null;
    });
    return this.flushing;
  }

  async report(range: TrafficRange): Promise<ApiTrafficReport> {
    const interval = pickInterval(range.from, range.to);
    const params = [range.from, range.to];
    const query = <T>(sql: string, extra: unknown[] = []): Promise<T[]> =>
      this.repository.query(sql, [...params, ...extra]);

    const [overview, timeseries, endpoints, statusCodes, errorCodes, topIps, topUsers] =
      await Promise.all([
        query<ApiTrafficReport['overview']>(
          `SELECT count(*)::int AS "total",
                  count(*) FILTER (WHERE "status_code" >= 500)::int AS "serverErrors",
                  count(*) FILTER (WHERE "status_code" BETWEEN 400 AND 499)::int AS "clientErrors",
                  COALESCE(round(avg("duration_ms")), 0)::int AS "avgMs",
                  COALESCE(percentile_cont(0.95) WITHIN GROUP (ORDER BY "duration_ms"), 0)::int AS "p95Ms",
                  count(DISTINCT "ip")::int AS "uniqueIps",
                  count(DISTINCT "user_id")::int AS "uniqueUsers"
             FROM "api_request_logs" WHERE ${RANGE}`,
        ),
        // Buckets in local time of the requested zone; generate_series fills the gaps.
        query<ApiTrafficReport['timeseries'][number]>(
          `WITH "buckets" AS (
             SELECT generate_series(
                      date_trunc($3, $1::timestamptz AT TIME ZONE $4),
                      date_trunc($3, ($2::timestamptz - interval '1 microsecond') AT TIME ZONE $4),
                      ('1 ' || $3)::interval) AS "bucket"
           ), "counts" AS (
             SELECT date_trunc($3, "created_at" AT TIME ZONE $4) AS "bucket",
                    count(*)::int AS "total",
                    count(*) FILTER (WHERE "status_code" >= 500)::int AS "serverErrors",
                    count(*) FILTER (WHERE "status_code" BETWEEN 400 AND 499)::int AS "clientErrors",
                    round(avg("duration_ms"))::int AS "avgMs"
               FROM "api_request_logs" WHERE ${RANGE}
              GROUP BY 1
           )
           SELECT to_char(b."bucket", 'YYYY-MM-DD"T"HH24:MI:SS') AS "bucket",
                  COALESCE(c."total", 0) AS "total",
                  COALESCE(c."serverErrors", 0) AS "serverErrors",
                  COALESCE(c."clientErrors", 0) AS "clientErrors",
                  COALESCE(c."avgMs", 0) AS "avgMs"
             FROM "buckets" b LEFT JOIN "counts" c ON c."bucket" = b."bucket"
            ORDER BY b."bucket"`,
          [interval, range.timezone],
        ),
        query<ApiTrafficReport['endpoints'][number]>(
          `SELECT "method", "route", count(*)::int AS "total",
                  count(*) FILTER (WHERE "status_code" >= 500)::int AS "serverErrors",
                  count(*) FILTER (WHERE "status_code" BETWEEN 400 AND 499)::int AS "clientErrors",
                  round(avg("duration_ms"))::int AS "avgMs",
                  percentile_cont(0.95) WITHIN GROUP (ORDER BY "duration_ms")::int AS "p95Ms"
             FROM "api_request_logs" WHERE ${RANGE}
            GROUP BY "method", "route" ORDER BY "total" DESC LIMIT 20`,
        ),
        query<ApiTrafficReport['statusCodes'][number]>(
          `SELECT "status_code" AS "statusCode", count(*)::int AS "total"
             FROM "api_request_logs" WHERE ${RANGE} GROUP BY 1 ORDER BY 1`,
        ),
        query<ApiTrafficReport['errorCodes'][number]>(
          `SELECT "error_code" AS "errorCode", count(*)::int AS "total"
             FROM "api_request_logs" WHERE ${RANGE} AND "error_code" IS NOT NULL
            GROUP BY 1 ORDER BY 2 DESC LIMIT 10`,
        ),
        query<ApiTrafficReport['topIps'][number]>(
          `SELECT "ip", count(*)::int AS "total",
                  count(*) FILTER (WHERE "status_code" >= 400)::int AS "errors",
                  count(DISTINCT "user_id")::int AS "users",
                  max("created_at") AS "lastSeenAt"
             FROM "api_request_logs" WHERE ${RANGE} AND "ip" IS NOT NULL
            GROUP BY "ip" ORDER BY "total" DESC LIMIT 10`,
        ),
        query<ApiTrafficReport['topUsers'][number]>(
          `SELECT l."user_id" AS "userId", u."email", u."full_name" AS "fullName",
                  count(*)::int AS "total",
                  count(*) FILTER (WHERE l."status_code" >= 400)::int AS "errors"
             FROM "api_request_logs" l LEFT JOIN "users" u ON u."id" = l."user_id"
            WHERE l."created_at" >= $1 AND l."created_at" < $2 AND l."user_id" IS NOT NULL
            GROUP BY l."user_id", u."email", u."full_name" ORDER BY "total" DESC LIMIT 10`,
        ),
      ]);

    return {
      from: range.from,
      to: range.to,
      interval,
      timezone: range.timezone,
      overview: overview[0] ?? {
        total: 0,
        serverErrors: 0,
        clientErrors: 0,
        avgMs: 0,
        p95Ms: 0,
        uniqueIps: 0,
        uniqueUsers: 0,
      },
      timeseries,
      endpoints,
      statusCodes,
      errorCodes,
      topIps,
      topUsers,
    };
  }

  /** Deletes records older than the retention period, in small batches (short locks). */
  async purgeExpired(): Promise<number> {
    const cutoff = new Date(Date.now() - this.retentionDays * 24 * 3600 * 1000);
    let deleted = 0;
    for (let batch = 0; batch < MAX_PURGE_BATCHES; batch += 1) {
      const result: [unknown[], number] = await this.repository.query(
        `DELETE FROM "api_request_logs" WHERE "id" IN (
           SELECT "id" FROM "api_request_logs" WHERE "created_at" < $1 ORDER BY "id" LIMIT $2)`,
        [cutoff, PURGE_BATCH_SIZE],
      );
      deleted += result[1];
      if (result[1] < PURGE_BATCH_SIZE) {
        break;
      }
    }
    return deleted;
  }

  private async write(records: ApiRequestRecord[]): Promise<void> {
    try {
      for (let start = 0; start < records.length; start += BATCH_SIZE) {
        const rows = records.slice(start, start + BATCH_SIZE).map((record) => ({
          createdAt: record.at,
          method: record.method,
          route: record.route,
          statusCode: record.statusCode,
          durationMs: record.durationMs,
          userId: record.userId,
          ip: record.ip,
          requestId: record.requestId,
          errorCode: record.errorCode,
        }));
        await this.repository.insert(rows);
      }
    } catch (error) {
      this.logger.error(
        { err: error, records: records.length },
        'Failed to store API request logs',
      );
    }
    if (this.dropped > 0) {
      this.logger.warn({ dropped: this.dropped }, 'API request logs dropped (buffer full)');
      this.dropped = 0;
    }
  }
}
