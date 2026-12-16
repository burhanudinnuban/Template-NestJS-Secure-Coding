import { type MigrationInterface, type QueryRunner } from 'typeorm';

/**
 * IP allow-list (database part — the master list lives in IP_WHITELIST_MASTER).
 *
 *  1. `ip_whitelist_entries` table. The PostgreSQL `cidr` type rejects malformed networks
 *     and compares values semantically, so the unique index also catches `2001:DB8::/32`
 *     vs. `2001:db8::/32`.
 *  2. System menu "IP Whitelist" under "Administration".
 *
 * Additive only (new table + new row): safe to run while the previous release is still
 * serving traffic (see docs/API-VERSIONING.md, "expand / contract").
 */
export class IpWhitelist1797389627361 implements MigrationInterface {
  name = 'IpWhitelist1797389627361';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "ip_whitelist_entries" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "cidr" cidr NOT NULL, "label" character varying(100) NOT NULL, "description" character varying(255), "is_active" boolean NOT NULL DEFAULT true, "expires_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_1d9297e454145e8e8477dda31ab" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_ip_whitelist_entries_cidr" ON "ip_whitelist_entries" ("cidr") `,
    );

    // "Visible to all" + required permission: every role that receives `ip-whitelist.read`
    // sees the menu. ON CONFLICT: a custom menu with the same code must not break the deploy.
    await queryRunner.query(
      `INSERT INTO "menus" ("code", "area", "parent_id", "labels", "path", "icon", "sort_order", "is_system", "visible_to_all", "required_permission")
        SELECT 'ip-whitelist', 'dashboard', parent."id", '{"id":"IP Whitelist","en":"IP Whitelist"}'::jsonb,
               '/ip-whitelist', 'globe', 40, true, true, 'ip-whitelist.read'
        FROM "menus" AS parent
        WHERE parent."code" = 'administration'
        ON CONFLICT ("code") DO NOTHING`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "menus" WHERE "code" = 'ip-whitelist' AND "is_system" = true`,
    );
    await queryRunner.query(`DROP INDEX "public"."UQ_ip_whitelist_entries_cidr"`);
    await queryRunner.query(`DROP TABLE "ip_whitelist_entries"`);
  }
}
