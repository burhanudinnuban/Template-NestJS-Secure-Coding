import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { checkMigration, formatFinding } from './migration-safety.js';

const MIGRATIONS_DIR = resolve(import.meta.dirname, 'migrations');
const migrationFiles = readdirSync(MIGRATIONS_DIR).filter((file) =>
  /^\d+-[A-Za-z0-9]+\.ts$/.test(file),
);

const migration = (up: string, extra = '') => `
${extra}
export class Example1 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    ${up}
  }
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(\`DROP TABLE "things"\`);
    await queryRunner.query(\`ALTER TABLE "users" DROP COLUMN "code"\`);
  }
}`;
const rules = (source: string) => checkMigration(source).map((finding) => finding.rule);

describe('migration safety — every migration in the project', () => {
  it.each(migrationFiles)('%s is safe for zero-downtime deploys', (file) => {
    const findings = checkMigration(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
    expect(
      findings.map(formatFinding),
      'Unsafe migration for a rolling deploy — see docs/API-VERSIONING.md (expand / contract)',
    ).toEqual([]);
  });
});

describe('checkMigration', () => {
  it('accepts additive changes and destructive down() methods', () => {
    expect(
      rules(
        migration(`
          await queryRunner.query(\`CREATE TABLE "things" ("id" uuid NOT NULL, "name" varchar NOT NULL)\`);
          await queryRunner.query(\`ALTER TABLE "users" ADD "nickname" character varying(50)\`);
          await queryRunner.query(\`ALTER TABLE "users" ADD "score" integer NOT NULL DEFAULT 0\`);
          await queryRunner.query(\`CREATE INDEX "IDX_x" ON "users" ("nickname")\`);
          await queryRunner.query(\`ALTER TABLE "users" DROP CONSTRAINT "CHK_old"\`);
        `),
      ),
    ).toEqual([]);
  });

  it.each([
    ['await queryRunner.query(`DROP TABLE "legacy"`);', 'drop-table'],
    ['await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "code"`);', 'drop-column'],
    [
      'await queryRunner.query(`ALTER TABLE "users" RENAME COLUMN "name" TO "full_name"`);',
      'rename',
    ],
    ['await queryRunner.query(`ALTER TABLE "old" RENAME TO "new"`);', 'rename'],
    [
      'await queryRunner.query(`ALTER TABLE "users" ALTER COLUMN "age" TYPE bigint`);',
      'alter-column-type',
    ],
    [
      'await queryRunner.query(`ALTER TABLE "users" ALTER COLUMN "age" SET NOT NULL`);',
      'set-not-null',
    ],
    [
      'await queryRunner.query(`ALTER TABLE "users" ADD "code" varchar(20) NOT NULL`);',
      'add-required-column',
    ],
    ['await queryRunner.query(\'TRUNCATE "audit_logs"\');', 'truncate'],
  ])('rejects %s', (statement, rule) => {
    expect(rules(migration(statement))).toEqual([rule]);
  });

  it('ignores SQL inside comments', () => {
    expect(rules(migration('// await queryRunner.query(`DROP TABLE "legacy"`);'))).toEqual([]);
  });

  it('allows a rule with an explicit, justified comment', () => {
    const source = migration(
      'await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "code"`);',
      '// migration-safety-allow: drop-column -- "users.code" unused since release 1.4',
    );
    expect(rules(source)).toEqual([]);
  });

  it('requires a reason and a known rule id in allow comments', () => {
    const statement = 'await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "code"`);';
    expect(rules(migration(statement, '// migration-safety-allow: drop-column -- ok'))).toEqual([
      'drop-column',
    ]);
    expect(
      rules(
        migration(statement, '// migration-safety-allow: drop-colum -- typo in the rule id here'),
      ),
    ).toEqual(['unknown-allow', 'drop-column']);
  });
});
