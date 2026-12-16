/**
 * MIGRATION SAFETY CHECK — keeps deployments zero-downtime and rollback-safe.
 *
 * During a rolling deploy the PREVIOUS release keeps serving traffic while the migrations of
 * the new release have already run (and a rollback runs the old code on the new schema).
 * So the `up()` of a migration must never break the previous release. The statements below
 * do, and are rejected by `npm test` / `npm run migration:check`:
 *
 *   DROP TABLE / DROP COLUMN / RENAME / ALTER COLUMN ... TYPE / SET NOT NULL /
 *   ADD COLUMN ... NOT NULL without DEFAULT / TRUNCATE
 *
 * Use expand -> migrate -> contract instead (docs/API-VERSIONING.md). The final "contract"
 * step (e.g. dropping a column no release uses any more) is allowed with an explicit,
 * reviewed comment in the migration file:
 *
 *   // migration-safety-allow: drop-column -- "users.legacy_code" unused since release 1.4
 */

export interface MigrationRule {
  id: string;
  test: (statement: string) => boolean;
  problem: string;
  safeAlternative: string;
}

export interface MigrationFinding {
  rule: string;
  statement: string;
  problem: string;
  safeAlternative: string;
}

const matches = (pattern: RegExp) => (statement: string) => pattern.test(statement);

export const MIGRATION_RULES: readonly MigrationRule[] = [
  {
    id: 'drop-table',
    test: matches(/\bDROP\s+TABLE\b/i),
    problem: 'the previous release still reads/writes this table',
    safeAlternative: 'stop using the table in one release, drop it in a later release',
  },
  {
    id: 'drop-column',
    test: matches(/\bDROP\s+COLUMN\b/i),
    problem:
      'the previous release still selects/inserts this column (TypeORM selects every column)',
    safeAlternative: 'remove it from the entity in one release, drop the column in a later release',
  },
  {
    id: 'rename',
    test: matches(/\bRENAME\b/i),
    problem: 'the previous release still uses the old name',
    safeAlternative:
      'add the new column/table, write both, backfill, switch reads, drop the old one later',
  },
  {
    id: 'alter-column-type',
    test: (statement) =>
      /\bALTER\s+COLUMN\s+"?\w+"?\s+TYPE\b/i.test(statement) ||
      /\bSET\s+DATA\s+TYPE\b/i.test(statement),
    problem:
      'the previous release may write values the new type rejects; the table is rewritten under lock',
    safeAlternative: 'add a new column with the new type, backfill, switch, drop the old one later',
  },
  {
    id: 'set-not-null',
    test: matches(/\bSET\s+NOT\s+NULL\b/i),
    problem:
      'the previous release may still insert NULL; existing NULL rows make the migration fail',
    safeAlternative:
      'deploy code that always writes the value, backfill, then add NOT NULL in a later release',
  },
  {
    id: 'add-required-column',
    test: (statement) =>
      /\bALTER\s+TABLE\b/i.test(statement) &&
      (/\bADD\s+"/i.test(statement) || /\bADD\s+COLUMN\s+"/i.test(statement)) &&
      /\bNOT\s+NULL\b/i.test(statement) &&
      !/\bDEFAULT\b/i.test(statement),
    problem:
      'fails on existing rows, and inserts from the previous release (which does not know the column) fail',
    safeAlternative: 'add the column as NULLable or with a DEFAULT',
  },
  {
    id: 'truncate',
    test: matches(/\bTRUNCATE\b/i),
    problem: 'deletes every row irreversibly',
    safeAlternative: 'delete the rows that must go with a WHERE clause, or keep them',
  },
];

const RULE_IDS = new Set(MIGRATION_RULES.map((rule) => rule.id));
const ALLOW_PATTERN = /migration-safety-allow:\s*([a-z-]+)\s*--\s*(\S.{9,})/;

interface ScannedSource {
  strings: string[];
  comments: string[];
}

/** Splits TypeScript source into string literals (the SQL) and comments. */
function scan(source: string): ScannedSource {
  const strings: string[] = [];
  const comments: string[] = [];
  let index = 0;
  while (index < source.length) {
    const char = source[index];
    const next = source[index + 1];
    if (char === '/' && next === '/') {
      const end = source.indexOf('\n', index);
      const stop = end === -1 ? source.length : end;
      comments.push(source.slice(index + 2, stop));
      index = stop;
    } else if (char === '/' && next === '*') {
      const end = source.indexOf('*/', index + 2);
      const stop = end === -1 ? source.length : end;
      comments.push(source.slice(index + 2, stop));
      index = stop + 2;
    } else if (char === '`' || char === "'" || char === '"') {
      let end = index + 1;
      let text = '';
      while (end < source.length && source[end] !== char) {
        if (source[end] === '\\') {
          text += source[end + 1] ?? '';
          end += 2;
          continue;
        }
        text += source[end];
        end += 1;
      }
      strings.push(text);
      index = end + 1;
    } else {
      index += 1;
    }
  }
  return { strings, comments };
}

/** The body of `up()` — `down()` is allowed to be destructive. */
function upSection(source: string): string {
  const start = source.search(/\basync\s+up\s*\(/);
  if (start === -1) {
    return source;
  }
  const end = source.slice(start).search(/\basync\s+down\s*\(/);
  return end === -1 ? source.slice(start) : source.slice(start, start + end);
}

/** Returns every unsafe statement in the `up()` of a migration file that is not explicitly allowed. */
export function checkMigration(source: string): MigrationFinding[] {
  const findings: MigrationFinding[] = [];
  const allowed = new Set<string>();

  for (const comment of scan(source).comments) {
    const match = ALLOW_PATTERN.exec(comment);
    if (!match?.[1]) {
      continue;
    }
    if (!RULE_IDS.has(match[1])) {
      findings.push({
        rule: 'unknown-allow',
        statement: comment.trim(),
        problem: `"${match[1]}" is not a migration-safety rule`,
        safeAlternative: `use one of: ${[...RULE_IDS].join(', ')}`,
      });
      continue;
    }
    allowed.add(match[1]);
  }

  for (const raw of scan(upSection(source)).strings) {
    const statement = raw.replace(/\s+/g, ' ').trim();
    for (const rule of MIGRATION_RULES) {
      if (!allowed.has(rule.id) && rule.test(statement)) {
        findings.push({
          rule: rule.id,
          statement: statement.length > 140 ? `${statement.slice(0, 140)}...` : statement,
          problem: rule.problem,
          safeAlternative: rule.safeAlternative,
        });
      }
    }
  }
  return findings;
}

export function formatFinding(finding: MigrationFinding): string {
  return `[${finding.rule}] ${finding.statement}\n    why: ${finding.problem}\n    instead: ${finding.safeAlternative}`;
}
