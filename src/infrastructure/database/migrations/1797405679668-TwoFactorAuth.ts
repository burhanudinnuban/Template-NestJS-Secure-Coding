import { type MigrationInterface, type QueryRunner } from 'typeorm';

/**
 * Two-factor authentication (TOTP).
 *
 *  1. `users`: encrypted TOTP secret, enrolment date, last used time step (replay
 *     protection) and the HMACs of the unused recovery codes.
 *  2. `roles.mfa_required`: users with such a role get NO permission until they enrol.
 *     Enabled for the `admin` system role (privileged access — ISO 27001 A.8.2/A.8.5).
 *
 * Additive only (nullable columns / columns with a DEFAULT): safe while the previous release
 * is still serving traffic (docs/API-VERSIONING.md, "expand / contract").
 */
export class TwoFactorAuth1797405679668 implements MigrationInterface {
  name = 'TwoFactorAuth1797405679668';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" ADD "mfa_enabled_at" TIMESTAMP WITH TIME ZONE`);
    await queryRunner.query(`ALTER TABLE "users" ADD "mfa_secret" character varying(255)`);
    await queryRunner.query(`ALTER TABLE "users" ADD "mfa_last_used_step" integer`);
    await queryRunner.query(
      `ALTER TABLE "users" ADD "mfa_recovery_codes" text array NOT NULL DEFAULT '{}'`,
    );
    await queryRunner.query(
      `ALTER TABLE "roles" ADD "mfa_required" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(`UPDATE "roles" SET "mfa_required" = true WHERE "code" = 'admin'`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "roles" DROP COLUMN "mfa_required"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "mfa_recovery_codes"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "mfa_last_used_step"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "mfa_secret"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "mfa_enabled_at"`);
  }
}
