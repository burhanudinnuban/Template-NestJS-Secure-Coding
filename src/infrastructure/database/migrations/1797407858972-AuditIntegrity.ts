import { type MigrationInterface, type QueryRunner } from 'typeorm';

/**
 * Tamper-evident audit trail (ISO 27001 A.8.15, OWASP A09).
 *
 *  1. `seq` (chain order), `prev_hash` and `hash` (HMAC seal, see audit-integrity.ts). Existing
 *     rows get a position but no seal: they are reported as "unsealed" by the verification.
 *  2. The database refuses UPDATE, DELETE and TRUNCATE on `audit_logs`, whoever asks —
 *     including the application's own database user.
 *
 * Additive: the previous release keeps inserting rows (they get a `seq` from the sequence and
 * are reported as unsealed); it never updates or deletes audit rows.
 */
export class AuditIntegrity1797407858972 implements MigrationInterface {
  name = 'AuditIntegrity1797407858972';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "audit_logs" ADD "seq" BIGSERIAL`);
    await queryRunner.query(`ALTER TABLE "audit_logs" ADD "prev_hash" character varying(64)`);
    await queryRunner.query(`ALTER TABLE "audit_logs" ADD "hash" character varying(64)`);
    await queryRunner.query(`CREATE UNIQUE INDEX "UQ_audit_logs_seq" ON "audit_logs" ("seq") `);
    await queryRunner.query(
      `CREATE INDEX "IDX_audit_logs_target" ON "audit_logs" ("target_type", "target_id") `,
    );

    await queryRunner.query(
      `CREATE FUNCTION "audit_logs_append_only"() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          RAISE EXCEPTION 'audit_logs is append-only: % is not allowed', TG_OP
            USING ERRCODE = 'insufficient_privilege';
        END
      $$`,
    );
    await queryRunner.query(
      `CREATE TRIGGER "audit_logs_no_update_delete" BEFORE UPDATE OR DELETE ON "audit_logs"
        FOR EACH ROW EXECUTE FUNCTION "audit_logs_append_only"()`,
    );
    // migration-safety-allow: truncate -- this statement BLOCKS truncation, it does not truncate
    await queryRunner.query(
      `CREATE TRIGGER "audit_logs_no_truncate" BEFORE TRUNCATE ON "audit_logs"
        FOR EACH STATEMENT EXECUTE FUNCTION "audit_logs_append_only"()`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TRIGGER "audit_logs_no_truncate" ON "audit_logs"`);
    await queryRunner.query(`DROP TRIGGER "audit_logs_no_update_delete" ON "audit_logs"`);
    await queryRunner.query(`DROP FUNCTION "audit_logs_append_only"()`);
    await queryRunner.query(`DROP INDEX "public"."IDX_audit_logs_target"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_audit_logs_seq"`);
    await queryRunner.query(`ALTER TABLE "audit_logs" DROP COLUMN "hash"`);
    await queryRunner.query(`ALTER TABLE "audit_logs" DROP COLUMN "prev_hash"`);
    await queryRunner.query(`ALTER TABLE "audit_logs" DROP COLUMN "seq"`);
  }
}
