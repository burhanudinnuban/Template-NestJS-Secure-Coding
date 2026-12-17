import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Splits administration into two system roles (see `system-roles.ts`):
 *
 *  - `superadmin` (NEW): every permission, including the superadmin-only ones that change
 *    system configuration (roles, IP allow-list, integrations). Two-factor auth required.
 *  - `admin`: from now on only the application flow — users, menus and files.
 *
 *  1. Creates the `superadmin` role. Refuses to run when a role with that code already exists:
 *     the code is now reserved for the role that has every permission.
 *  2. Moves every current administrator to `superadmin`, so nobody loses access, and gives
 *     `superadmin` every menu that was restricted to `admin`.
 *  3. Gives `admin` explicit application-flow permissions (they used to be implicit).
 *  4. Removes superadmin-only permissions from every other role — the application ignores
 *     them anyway (`effectivePermissionsOf`); this keeps the stored data honest.
 *
 * The permission codes are written out (not imported) so this migration never changes when
 * the code does. During a rolling deployment, instances of the previous release treat the
 * moved administrators as having no permission until they are replaced (fails closed).
 *
 * down() restores the previous model (every superadmin becomes `admin`, which then has every
 * permission again). It cannot restore the superadmin-only permissions removed in step 4.
 */
export class SuperadminRole1797468266870 implements MigrationInterface {
  name = 'SuperadminRole1797468266870';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const existing = (await queryRunner.query(
      `SELECT 1 FROM "roles" WHERE "code" = 'superadmin'`,
    )) as unknown[];
    if (existing.length > 0) {
      throw new Error(
        'A role with the code "superadmin" already exists. Move its users to another role and ' +
          'delete it first: the code is now reserved for the system role with every permission.',
      );
    }

    // 1. The role itself.
    await queryRunner.query(
      `INSERT INTO "roles" ("code", "name", "description", "is_system", "permissions", "mfa_required")
        VALUES ('superadmin', 'Super Administrator',
          'Full access, including system configuration: roles, IP allow-list and integrations.',
          true, '{}', true)`,
    );

    // 2. Current administrators become superadmins (and see the menus they saw before).
    await queryRunner.query(
      `INSERT INTO "user_roles" ("user_id", "role_id")
        SELECT ur."user_id", sa."id"
        FROM "user_roles" ur
        JOIN "roles" a ON a."id" = ur."role_id" AND a."code" = 'admin'
        CROSS JOIN "roles" sa
        WHERE sa."code" = 'superadmin'
        ON CONFLICT DO NOTHING`,
    );
    await queryRunner.query(
      `DELETE FROM "user_roles"
        WHERE "role_id" = (SELECT "id" FROM "roles" WHERE "code" = 'admin')
          AND "user_id" IN (
            SELECT ur."user_id" FROM "user_roles" ur
            JOIN "roles" sa ON sa."id" = ur."role_id" AND sa."code" = 'superadmin')`,
    );
    await queryRunner.query(
      `INSERT INTO "menu_roles" ("menu_id", "role_id")
        SELECT mr."menu_id", sa."id"
        FROM "menu_roles" mr
        JOIN "roles" a ON a."id" = mr."role_id" AND a."code" = 'admin'
        CROSS JOIN "roles" sa
        WHERE sa."code" = 'superadmin'
        ON CONFLICT DO NOTHING`,
    );

    // 3. Admin = application flow.
    await queryRunner.query(
      `UPDATE "roles" SET
          "permissions" = '{files.manage-all,files.read,files.write,menus.manage,menus.read,users.create,users.delete,users.read,users.update}',
          "updated_at" = now()
        WHERE "code" = 'admin'`,
    );
    await queryRunner.query(
      `UPDATE "roles" SET "description" = 'Runs the application flow: users, menus and files.'
        WHERE "code" = 'admin' AND "description" = 'Full access to every feature.'`,
    );

    // 4. Superadmin-only permissions belong to no other role.
    await queryRunner.query(
      `UPDATE "roles" SET
          "permissions" = ARRAY(
            SELECT p FROM unnest("permissions") AS p
            WHERE p <> ALL ('{roles.read,roles.manage,ip-whitelist.read,ip-whitelist.manage,integrations.read}'::text[])
            ORDER BY p),
          "updated_at" = now()
        WHERE "code" <> 'superadmin'
          AND "permissions" && '{roles.read,roles.manage,ip-whitelist.read,ip-whitelist.manage,integrations.read}'::text[]`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Every superadmin becomes an admin again (admin = every permission in the old model).
    await queryRunner.query(
      `INSERT INTO "user_roles" ("user_id", "role_id")
        SELECT ur."user_id", a."id"
        FROM "user_roles" ur
        JOIN "roles" sa ON sa."id" = ur."role_id" AND sa."code" = 'superadmin'
        CROSS JOIN "roles" a
        WHERE a."code" = 'admin'
        ON CONFLICT DO NOTHING`,
    );
    await queryRunner.query(
      `INSERT INTO "menu_roles" ("menu_id", "role_id")
        SELECT mr."menu_id", a."id"
        FROM "menu_roles" mr
        JOIN "roles" sa ON sa."id" = mr."role_id" AND sa."code" = 'superadmin'
        CROSS JOIN "roles" a
        WHERE a."code" = 'admin'
        ON CONFLICT DO NOTHING`,
    );
    await queryRunner.query(
      `DELETE FROM "user_roles"
        WHERE "role_id" = (SELECT "id" FROM "roles" WHERE "code" = 'superadmin')`,
    );
    // The role's remaining menu_roles rows are removed by ON DELETE CASCADE.
    await queryRunner.query(`DELETE FROM "roles" WHERE "code" = 'superadmin'`);

    await queryRunner.query(
      `UPDATE "roles" SET "description" = 'Full access to every feature.'
        WHERE "code" = 'admin' AND "description" = 'Runs the application flow: users, menus and files.'`,
    );
    await queryRunner.query(
      `UPDATE "roles" SET "permissions" = '{}', "updated_at" = now() WHERE "code" = 'admin'`,
    );
  }
}
