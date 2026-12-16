import { type MigrationInterface, type QueryRunner } from 'typeorm';

/**
 * Dynamic RBAC + editable menus.
 *
 *  1. `roles` table with the two system roles (admin, user).
 *  2. `user_roles` (many-to-many) — the old `users.role` column is migrated into it, then dropped.
 *  3. `menus` + `menu_roles` with the default public and dashboard menus.
 *
 * Schema statements were generated from the entities (`npm run migration:generate`);
 * the data statements were added by hand. Run `npm run migration:generate -- Check` afterwards:
 * it must report that there are no changes.
 */
export class RbacAndMenus1797320237233 implements MigrationInterface {
  name = 'RbacAndMenus1797320237233';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ---------- 1. Roles ----------
    await queryRunner.query(
      `CREATE TABLE "roles" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "code" character varying(50) NOT NULL, "name" character varying(100) NOT NULL, "description" character varying(255), "is_system" boolean NOT NULL DEFAULT false, "permissions" text array NOT NULL DEFAULT '{}', CONSTRAINT "PK_c1433d71a4838793a49dcad46ab" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE UNIQUE INDEX "UQ_roles_code" ON "roles"  ("code") `);
    // The admin role needs no stored permissions: it always has all of them (system-roles.ts).
    await queryRunner.query(
      `INSERT INTO "roles" ("code", "name", "description", "is_system", "permissions") VALUES
        ('admin', 'Administrator', 'Full access to every feature.', true, '{}'),
        ('user', 'User', 'Default role of new accounts.', true, '{files.read,files.write}')`,
    );

    // ---------- 2. User <-> role ----------
    await queryRunner.query(
      `CREATE TABLE "user_roles" ("user_id" uuid NOT NULL, "role_id" uuid NOT NULL, CONSTRAINT "PK_23ed6f04fe43066df08379fd034" PRIMARY KEY ("user_id", "role_id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_87b8888186ca9769c960e92687" ON "user_roles"  ("user_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_b23c65e50a758245a33ee35fda" ON "user_roles"  ("role_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "user_roles" ADD CONSTRAINT "FK_87b8888186ca9769c960e926870" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
    );
    await queryRunner.query(
      `ALTER TABLE "user_roles" ADD CONSTRAINT "FK_b23c65e50a758245a33ee35fda1" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE`,
    );
    // Keep every existing (not deleted) user's access: users.role -> user_roles.
    await queryRunner.query(
      `INSERT INTO "user_roles" ("user_id", "role_id")
        SELECT u."id", r."id" FROM "users" u JOIN "roles" r ON r."code" = u."role"
        WHERE u."deleted_at" IS NULL`,
    );
    await queryRunner.query(`ALTER TABLE "users" DROP CONSTRAINT "CHK_users_role"`);
    // Template baseline: shipped together with the code that reads `user_roles`, before any
    // production deployment. In a live system this would be a separate, later release.
    // migration-safety-allow: drop-column -- users.role was moved to user_roles above (baseline)
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "role"`);

    // ---------- 3. Menus ----------
    await queryRunner.query(
      `CREATE TABLE "menus" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "code" character varying(50) NOT NULL, "area" character varying(20) NOT NULL, "parent_id" uuid, "labels" jsonb NOT NULL, "path" character varying(500), "icon" character varying(50), "sort_order" integer NOT NULL DEFAULT '0', "is_active" boolean NOT NULL DEFAULT true, "is_system" boolean NOT NULL DEFAULT false, "visible_to_all" boolean NOT NULL DEFAULT false, "required_permission" character varying(100), CONSTRAINT "CHK_menus_area" CHECK ("area" IN ('public', 'dashboard')), CONSTRAINT "PK_3fec3d93327f4538e0cbd4349c4" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_menus_area" ON "menus"  ("area") `);
    await queryRunner.query(`CREATE UNIQUE INDEX "UQ_menus_code" ON "menus"  ("code") `);
    await queryRunner.query(
      `ALTER TABLE "menus" ADD CONSTRAINT "FK_00ccc1ed4e9fc23bc1246269359" FOREIGN KEY ("parent_id") REFERENCES "menus"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `CREATE TABLE "menu_roles" ("menu_id" uuid NOT NULL, "role_id" uuid NOT NULL, CONSTRAINT "PK_36a19d3d4c0d3797159fd55252f" PRIMARY KEY ("menu_id", "role_id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_43837f00052fcc1cb9e48ac192" ON "menu_roles"  ("menu_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_3c318d7fa71ce1ef7df82ae149" ON "menu_roles"  ("role_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "menu_roles" ADD CONSTRAINT "FK_43837f00052fcc1cb9e48ac1927" FOREIGN KEY ("menu_id") REFERENCES "menus"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
    );
    await queryRunner.query(
      `ALTER TABLE "menu_roles" ADD CONSTRAINT "FK_3c318d7fa71ce1ef7df82ae149e" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
    );

    // Default menus. Admin pages are "visible to all" + a required permission, so every role
    // that receives e.g. `users.read` automatically sees the Users menu.
    await queryRunner.query(
      `INSERT INTO "menus" ("code", "area", "labels", "path", "icon", "sort_order", "is_system", "visible_to_all", "required_permission") VALUES
        ('home',           'public',    '{"id":"Beranda","en":"Home"}',                 '/',          'home',      10,  true,  true, NULL),
        ('about',          'public',    '{"id":"Tentang","en":"About"}',                '/about',     'info',      20,  false, true, NULL),
        ('contact',        'public',    '{"id":"Kontak","en":"Contact"}',               '/contact',   'mail',      30,  false, true, NULL),
        ('dashboard',      'dashboard', '{"id":"Dasbor","en":"Dashboard"}',             '/dashboard', 'dashboard', 10,  true,  true, NULL),
        ('files',          'dashboard', '{"id":"Berkas","en":"Files"}',                 '/files',     'folder',    20,  true,  true, 'files.read'),
        ('administration', 'dashboard', '{"id":"Administrasi","en":"Administration"}',  NULL,         'settings',  90,  true,  true, NULL),
        ('profile',        'dashboard', '{"id":"Profil","en":"Profile"}',               '/profile',   'user',      100, true,  true, NULL)`,
    );
    await queryRunner.query(
      `INSERT INTO "menus" ("code", "area", "parent_id", "labels", "path", "icon", "sort_order", "is_system", "visible_to_all", "required_permission")
        SELECT v.code, 'dashboard', parent."id", v.labels::jsonb, v.path, v.icon, v.sort_order, true, true, v.permission
        FROM (VALUES
          ('users', '{"id":"Pengguna","en":"Users"}',                   '/users', 'users',  10, 'users.read'),
          ('roles', '{"id":"Peran & Hak Akses","en":"Roles & Permissions"}', '/roles', 'shield', 20, 'roles.read'),
          ('menus', '{"id":"Menu","en":"Menus"}',                       '/menus', 'menu',   30, 'menus.read')
        ) AS v(code, labels, path, icon, sort_order, permission)
        CROSS JOIN (SELECT "id" FROM "menus" WHERE "code" = 'administration') AS parent`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "menu_roles" DROP CONSTRAINT "FK_3c318d7fa71ce1ef7df82ae149e"`,
    );
    await queryRunner.query(
      `ALTER TABLE "menu_roles" DROP CONSTRAINT "FK_43837f00052fcc1cb9e48ac1927"`,
    );
    await queryRunner.query(`DROP INDEX "public"."IDX_3c318d7fa71ce1ef7df82ae149"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_43837f00052fcc1cb9e48ac192"`);
    await queryRunner.query(`DROP TABLE "menu_roles"`);
    await queryRunner.query(`ALTER TABLE "menus" DROP CONSTRAINT "FK_00ccc1ed4e9fc23bc1246269359"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_menus_code"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_menus_area"`);
    await queryRunner.query(`DROP TABLE "menus"`);

    // Back to one role per user: admins stay admins, everyone else becomes "user".
    await queryRunner.query(
      `ALTER TABLE "users" ADD "role" character varying(20) NOT NULL DEFAULT 'user'`,
    );
    await queryRunner.query(
      `UPDATE "users" u SET "role" = 'admin' WHERE EXISTS (
        SELECT 1 FROM "user_roles" ur JOIN "roles" r ON r."id" = ur."role_id"
        WHERE ur."user_id" = u."id" AND r."code" = 'admin')`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD CONSTRAINT "CHK_users_role" CHECK ("role" IN ('admin', 'user'))`,
    );

    await queryRunner.query(
      `ALTER TABLE "user_roles" DROP CONSTRAINT "FK_b23c65e50a758245a33ee35fda1"`,
    );
    await queryRunner.query(
      `ALTER TABLE "user_roles" DROP CONSTRAINT "FK_87b8888186ca9769c960e926870"`,
    );
    await queryRunner.query(`DROP INDEX "public"."IDX_b23c65e50a758245a33ee35fda"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_87b8888186ca9769c960e92687"`);
    await queryRunner.query(`DROP TABLE "user_roles"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_roles_code"`);
    await queryRunner.query(`DROP TABLE "roles"`);
  }
}
