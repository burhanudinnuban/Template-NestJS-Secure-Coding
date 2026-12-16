/**
 * Seeds the first administrator account (with the `admin` role).
 *
 *   npm run seed
 *
 * Reads SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD from the environment. The password must
 * satisfy the password policy. Change it right after the first login.
 */
import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { isStrongPassword } from 'class-validator';
import { z } from 'zod';
import { PasswordHasher } from '../../../common/security/password-hasher.service.js';
import { SystemRoles } from '../../../modules/access-control/system-roles.js';
import { PASSWORD_POLICY } from '../../../modules/users/users.constants.js';
import dataSource from '../data-source.js';

if (existsSync('.env')) {
  process.loadEnvFile('.env');
}

const seedEnv = z
  .object({
    SEED_ADMIN_EMAIL: z.email(),
    SEED_ADMIN_PASSWORD: z.string().max(128),
    SEED_ADMIN_NAME: z.string().min(1).max(150).default('Administrator'),
  })
  .parse(process.env);

async function seed(): Promise<void> {
  if (!isStrongPassword(seedEnv.SEED_ADMIN_PASSWORD, PASSWORD_POLICY)) {
    throw new Error('SEED_ADMIN_PASSWORD does not satisfy the password policy');
  }
  // The example password from .env.example is public knowledge: never allow it in production.
  if (process.env.NODE_ENV === 'production' && /change[-_]?me/i.test(seedEnv.SEED_ADMIN_PASSWORD)) {
    throw new Error('SEED_ADMIN_PASSWORD still has the example value — set a unique password');
  }

  await dataSource.initialize();
  try {
    const email = seedEnv.SEED_ADMIN_EMAIL.trim().toLowerCase();
    const existing: unknown[] = await dataSource.query(
      'SELECT id FROM users WHERE email = $1 AND deleted_at IS NULL',
      [email],
    );
    if (existing.length > 0) {
      process.stdout.write(`Admin ${email} already exists — skipping.\n`);
      return;
    }

    const adminRole: { id: string }[] = await dataSource.query(
      'SELECT id FROM roles WHERE code = $1',
      [SystemRoles.ADMIN],
    );
    const adminRoleId = adminRole[0]?.id;
    if (!adminRoleId) {
      throw new Error('Role "admin" not found — run the migrations first (npm run migration:run)');
    }

    const passwordHash = await new PasswordHasher().hash(seedEnv.SEED_ADMIN_PASSWORD);
    // Parameterized queries ($1, $2, ...) — never concatenate values into SQL.
    await dataSource.transaction(async (manager) => {
      const inserted: { id: string }[] = await manager.query(
        'INSERT INTO users (email, full_name, password_hash) VALUES ($1, $2, $3) RETURNING id',
        [email, seedEnv.SEED_ADMIN_NAME, passwordHash],
      );
      await manager.query('INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)', [
        inserted[0]?.id,
        adminRoleId,
      ]);
    });
    process.stdout.write(`Admin ${email} created.\n`);
  } finally {
    await dataSource.destroy();
  }
}

seed().catch((error: unknown) => {
  process.stderr.write(`Seed failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
