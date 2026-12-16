import { type MigrationInterface, type QueryRunner } from 'typeorm';

/**
 * Monitoring: API traffic analytics + security warning detector.
 *
 *  1. `api_request_logs`: one row per API request (route template, status, duration, user,
 *     IP), deleted after ANALYTICS_RETENTION_DAYS.
 *  2. `security_alerts`: alerts of the detector. The partial unique index makes the detector's
 *     upsert atomic: one active alert per rule and subject.
 *  3. Menu group "Monitoring" with Audit Log, API Analytics and Security Alerts. Like the other
 *     system menus they are "visible to all" + a required permission.
 *
 * Additive only (new tables + new rows).
 */
export class Monitoring1797408265585 implements MigrationInterface {
  name = 'Monitoring1797408265585';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "api_request_logs" ("id" BIGSERIAL NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL, "method" character varying(10) NOT NULL, "route" character varying(200) NOT NULL, "status_code" smallint NOT NULL, "duration_ms" integer NOT NULL, "user_id" uuid, "ip" character varying(45), "request_id" character varying(64), "error_code" character varying(64), CONSTRAINT "PK_fca5e76fc039cd1cb8f67374cd6" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_api_request_logs_created_at" ON "api_request_logs" ("created_at") `,
    );

    await queryRunner.query(
      `CREATE TABLE "security_alerts" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "rule" character varying(64) NOT NULL, "severity" character varying(16) NOT NULL, "status" character varying(16) NOT NULL DEFAULT 'open', "subject_type" character varying(16) NOT NULL, "subject" character varying(128) NOT NULL, "details" jsonb NOT NULL DEFAULT '{}', "occurrences" integer NOT NULL DEFAULT '1', "first_seen_at" TIMESTAMP WITH TIME ZONE NOT NULL, "last_seen_at" TIMESTAMP WITH TIME ZONE NOT NULL, "handled_by" uuid, "handled_at" TIMESTAMP WITH TIME ZONE, "note" character varying(500), CONSTRAINT "PK_0024f4bc0437b38d627158a1c18" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_security_alerts_active" ON "security_alerts" ("rule", "subject") WHERE "status" <> 'resolved'`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_security_alerts_status_last_seen" ON "security_alerts" ("status", "last_seen_at") `,
    );

    await queryRunner.query(
      `INSERT INTO "menus" ("code", "area", "labels", "path", "icon", "sort_order", "is_system", "visible_to_all", "required_permission")
        VALUES ('monitoring', 'dashboard', '{"id":"Monitoring","en":"Monitoring"}', NULL, 'chart', 80, true, true, NULL)
        ON CONFLICT ("code") DO NOTHING`,
    );
    await queryRunner.query(
      `INSERT INTO "menus" ("code", "area", "parent_id", "labels", "path", "icon", "sort_order", "is_system", "visible_to_all", "required_permission")
        SELECT v.code, 'dashboard', parent."id", v.labels::jsonb, v.path, v.icon, v.sort_order, true, true, v.permission
        FROM (VALUES
          ('audit-logs',      '{"id":"Jejak Audit","en":"Audit Trail"}',              '/audit-logs',      'clipboard', 10, 'audit.read'),
          ('api-analytics',   '{"id":"Analitik API","en":"API Analytics"}',           '/analytics',       'chart',     20, 'analytics.read'),
          ('security-alerts', '{"id":"Peringatan Keamanan","en":"Security Alerts"}',  '/security-alerts', 'shield',    30, 'security-alerts.read')
        ) AS v(code, labels, path, icon, sort_order, permission)
        CROSS JOIN (SELECT "id" FROM "menus" WHERE "code" = 'monitoring') AS parent
        ON CONFLICT ("code") DO NOTHING`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "menus" WHERE "code" IN ('audit-logs', 'api-analytics', 'security-alerts') AND "is_system" = true`,
    );
    await queryRunner.query(
      `DELETE FROM "menus" WHERE "code" = 'monitoring' AND "is_system" = true`,
    );
    await queryRunner.query(`DROP INDEX "public"."IDX_security_alerts_status_last_seen"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_security_alerts_active"`);
    await queryRunner.query(`DROP TABLE "security_alerts"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_api_request_logs_created_at"`);
    await queryRunner.query(`DROP TABLE "api_request_logs"`);
  }
}
