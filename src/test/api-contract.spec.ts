/**
 * API contract guard — runs with `npm test` (and in CI).
 *
 * Fails when the API would break clients that use the deployed contract
 * (`api-contract/openapi.json`). For a breaking change, add a NEW API version instead
 * (docs/API-VERSIONING.md). For a compatible change, accept it with
 * `npm run api:contract:update` and commit the updated snapshot — reviewers see the
 * contract change in the pull request.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { generateOpenApiContract } from './api-contract/generate-contract.js';
import {
  findBreakingChanges,
  normalizeOpenApi,
  type OpenApiDocument,
} from './api-contract/openapi-contract.js';

const SNAPSHOT = resolve(import.meta.dirname, '..', '..', 'api-contract', 'openapi.json');
const UPDATE = process.env.API_CONTRACT_UPDATE === 'true';

const serialize = (document: OpenApiDocument) => `${JSON.stringify(document, null, 2)}\n`;

describe('API contract', () => {
  it('stays backward compatible with the deployed contract', async () => {
    const current = await generateOpenApiContract();
    const deployed = existsSync(SNAPSHOT)
      ? normalizeOpenApi(JSON.parse(readFileSync(SNAPSHOT, 'utf8')) as OpenApiDocument)
      : null;
    const breaking = deployed ? findBreakingChanges(deployed, current) : [];

    if (UPDATE) {
      mkdirSync(dirname(SNAPSHOT), { recursive: true });
      writeFileSync(SNAPSHOT, serialize(current));
      if (breaking.length > 0) {
        process.emitWarning(
          `API contract updated WITH ${breaking.length} BREAKING change(s) — only acceptable ` +
            `for endpoints past their sunset date:\n  - ${breaking.join('\n  - ')}`,
        );
      }
      return;
    }

    expect(deployed, 'No API contract yet: run `npm run api:contract:update`').not.toBeNull();
    expect(
      breaking,
      'BREAKING API change(s) — clients in production would fail. Keep the old behaviour and ' +
        'add a new API version (docs/API-VERSIONING.md).',
    ).toEqual([]);
    expect(
      serialize(current) === serialize(deployed!),
      'The API changed in a backward-compatible way. Run `npm run api:contract:update` and ' +
        'commit api-contract/openapi.json.',
    ).toBe(true);
  }, 60_000);
});
