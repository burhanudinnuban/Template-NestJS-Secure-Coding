/**
 * API CONTRACT CHECK — detects changes that would break clients already in production.
 *
 * The OpenAPI document generated from the code is compared with the committed snapshot
 * `api-contract/openapi.json` (the contract that is deployed). See docs/API-VERSIONING.md.
 *
 * Breaking (needs a NEW API version instead):
 *   - endpoint or HTTP method removed, success status code changed
 *   - request: new required field/parameter, field/parameter removed (unknown properties are
 *     rejected with 400), type changed, accepted enum value removed, null no longer accepted
 *   - response: field removed, field no longer always present, type changed, may now be null
 * Not breaking: new endpoint, new optional request field, new response field.
 */

type Json = Record<string, unknown>;
export interface OpenApiDocument {
  paths?: Record<string, Record<string, unknown>>;
  components?: { schemas?: Record<string, unknown> };
  [key: string]: unknown;
}

const HTTP_METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];
/** Documentation-only keys: changing them never breaks a client. */
const DOC_ONLY_KEYS = new Set([
  'description',
  'summary',
  'example',
  'examples',
  'tags',
  'operationId',
]);
const MAX_DEPTH = 32;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Removes documentation-only data and sorts keys, so the snapshot only changes with the contract. */
export function normalizeOpenApi(document: OpenApiDocument): OpenApiDocument {
  const contract = {
    openapi: document.openapi,
    paths: document.paths ?? {},
    components: { schemas: document.components?.schemas ?? {} },
  };
  return normalizeValue(contract) as OpenApiDocument;
}

function normalizeValue(value: unknown, parentKey?: string): unknown {
  if (Array.isArray(value)) {
    const items = value.map((item) => normalizeValue(item));
    // Order of `required` / `enum` has no meaning.
    return parentKey === 'required' || parentKey === 'enum'
      ? [...items].sort((a, b) => String(a).localeCompare(String(b)))
      : items;
  }
  if (!isObject(value)) {
    return value;
  }
  // Property names are user data, not documentation keys: keep all of them.
  const isPropertyMap =
    parentKey === 'properties' || parentKey === 'schemas' || parentKey === 'paths';
  return Object.fromEntries(
    Object.keys(value)
      .filter((key) => isPropertyMap || !DOC_ONLY_KEYS.has(key))
      .sort()
      .map((key) => [key, normalizeValue(value[key], key)]),
  );
}

/** Lists every breaking change between the deployed contract and the current one. */
export function findBreakingChanges(before: OpenApiDocument, after: OpenApiDocument): string[] {
  const issues: string[] = [];
  const context = { before, after, issues };

  for (const [path, beforeItem] of Object.entries(before.paths ?? {})) {
    const afterItem = after.paths?.[path];
    for (const method of HTTP_METHODS) {
      const beforeOp = beforeItem[method];
      if (!isObject(beforeOp)) {
        continue;
      }
      const label = `${method.toUpperCase()} ${path}`;
      const afterOp = afterItem?.[method];
      if (!isObject(afterOp)) {
        issues.push(`${label}: endpoint removed`);
        continue;
      }
      compareSecurity(label, beforeOp, afterOp, issues);
      compareParameters(context, label, beforeOp, afterOp);
      compareRequestBody(context, label, beforeOp, afterOp);
      compareResponses(context, label, beforeOp, afterOp);
    }
  }
  return issues;
}

interface Context {
  before: OpenApiDocument;
  after: OpenApiDocument;
  issues: string[];
}
type Direction = 'request' | 'response';

function compareSecurity(label: string, before: Json, after: Json, issues: string[]): void {
  const wasPublic = !Array.isArray(before.security) || before.security.length === 0;
  const isPublic = !Array.isArray(after.security) || after.security.length === 0;
  if (wasPublic && !isPublic) {
    issues.push(`${label}: now requires authentication`);
  }
}

function parameters(operation: Json): Map<string, Json> {
  const list = Array.isArray(operation.parameters) ? operation.parameters : [];
  return new Map(
    list.filter(isObject).map((param) => [`${String(param.in)}:${String(param.name)}`, param]),
  );
}

function compareParameters(context: Context, label: string, before: Json, after: Json): void {
  const beforeParams = parameters(before);
  const afterParams = parameters(after);
  for (const [key, param] of beforeParams) {
    const next = afterParams.get(key);
    if (!next) {
      context.issues.push(`${label}: parameter "${key}" removed`);
      continue;
    }
    if (next.required === true && param.required !== true) {
      context.issues.push(`${label}: parameter "${key}" became required`);
    }
    compareSchema(
      context,
      `${label} parameter "${key}"`,
      param.schema,
      next.schema,
      'request',
      0,
      new Set(),
    );
  }
  for (const [key, param] of afterParams) {
    if (!beforeParams.has(key) && param.required === true) {
      context.issues.push(`${label}: new required parameter "${key}"`);
    }
  }
}

function jsonSchema(holder: unknown): unknown {
  if (!isObject(holder) || !isObject(holder.content)) {
    return undefined;
  }
  const media = holder.content['application/json'];
  return isObject(media) ? media.schema : undefined;
}

function compareRequestBody(context: Context, label: string, before: Json, after: Json): void {
  const beforeBody = before.requestBody;
  const afterBody = after.requestBody;
  if (!isObject(afterBody)) {
    return; // body no longer read: extra data from old clients is simply ignored
  }
  if (!isObject(beforeBody)) {
    if (afterBody.required === true) {
      context.issues.push(`${label}: request body became required`);
    }
    return;
  }
  compareSchema(
    context,
    `${label} request`,
    jsonSchema(beforeBody),
    jsonSchema(afterBody),
    'request',
    0,
    new Set(),
  );
}

function compareResponses(context: Context, label: string, before: Json, after: Json): void {
  const beforeResponses = isObject(before.responses) ? before.responses : {};
  const afterResponses = isObject(after.responses) ? after.responses : {};
  for (const [status, response] of Object.entries(beforeResponses)) {
    if (!/^2\d\d$/.test(status)) {
      continue;
    }
    const next = afterResponses[status];
    if (next === undefined) {
      context.issues.push(`${label}: success status ${status} no longer returned`);
      continue;
    }
    compareSchema(
      context,
      `${label} response ${status}`,
      jsonSchema(response),
      jsonSchema(next),
      'response',
      0,
      new Set(),
    );
  }
}

/** Resolves `$ref` and merges `allOf`, so both sides are compared as plain schemas. */
function resolve(document: OpenApiDocument, schema: unknown, depth = 0): Json | undefined {
  if (!isObject(schema) || depth > MAX_DEPTH) {
    return undefined;
  }
  if (typeof schema.$ref === 'string') {
    const name = schema.$ref.replace('#/components/schemas/', '');
    return resolve(document, document.components?.schemas?.[name], depth + 1);
  }
  if (Array.isArray(schema.allOf)) {
    const merged: Json = { ...schema, properties: {}, required: [] };
    delete merged.allOf;
    for (const part of schema.allOf) {
      const resolved = resolve(document, part, depth + 1);
      if (!resolved) {
        continue;
      }
      Object.assign(
        merged.properties as Json,
        isObject(resolved.properties) ? resolved.properties : {},
      );
      (merged.required as unknown[]).push(
        ...(Array.isArray(resolved.required) ? resolved.required : []),
      );
      for (const key of ['type', 'nullable', 'enum', 'items'] as const) {
        if (resolved[key] !== undefined) {
          merged[key] = resolved[key];
        }
      }
    }
    Object.assign(merged.properties as Json, isObject(schema.properties) ? schema.properties : {});
    return merged;
  }
  return schema;
}

function compareSchema(
  context: Context,
  location: string,
  beforeRaw: unknown,
  afterRaw: unknown,
  direction: Direction,
  depth: number,
  seen: Set<string>,
): void {
  if (depth > MAX_DEPTH || beforeRaw === undefined) {
    return;
  }
  // Recursive schemas (e.g. a menu tree): compare each pair of references once.
  const refKey = `${direction}|${refOf(beforeRaw)}|${refOf(afterRaw)}`;
  if (refOf(beforeRaw) && seen.has(refKey)) {
    return;
  }
  const nextSeen = new Set(seen).add(refKey);

  const before = resolve(context.before, beforeRaw);
  const after = resolve(context.after, afterRaw);
  if (!before) {
    return;
  }
  if (!after) {
    context.issues.push(`${location}: schema removed`);
    return;
  }

  const issue = (message: string) => context.issues.push(`${location}: ${message}`);

  if (
    typeof before.type === 'string' &&
    typeof after.type === 'string' &&
    before.type !== after.type
  ) {
    issue(`type changed from ${before.type} to ${after.type}`);
    return;
  }
  if (direction === 'response' && before.nullable !== true && after.nullable === true) {
    issue('may now be null');
  }
  if (direction === 'request' && before.nullable === true && after.nullable !== true) {
    issue('null is no longer accepted');
  }
  if (direction === 'request' && Array.isArray(before.enum)) {
    const allowed = new Set(Array.isArray(after.enum) ? after.enum : before.enum);
    const removed = before.enum.filter((value) => !allowed.has(value));
    if (removed.length > 0) {
      issue(`enum value(s) no longer accepted: ${removed.join(', ')}`);
    }
  }

  const beforeProps = isObject(before.properties) ? before.properties : {};
  const afterProps = isObject(after.properties) ? after.properties : {};
  const beforeRequired = new Set(Array.isArray(before.required) ? before.required : []);
  const afterRequired = new Set(Array.isArray(after.required) ? after.required : []);

  for (const [name, schema] of Object.entries(beforeProps)) {
    if (!(name in afterProps)) {
      issue(
        direction === 'request'
          ? `field "${name}" removed (old clients that still send it get 400)`
          : `field "${name}" removed`,
      );
      continue;
    }
    if (direction === 'response' && beforeRequired.has(name) && !afterRequired.has(name)) {
      issue(`field "${name}" is no longer always present`);
    }
    compareSchema(
      context,
      `${location}.${name}`,
      schema,
      afterProps[name],
      direction,
      depth + 1,
      nextSeen,
    );
  }
  if (direction === 'request') {
    for (const name of afterRequired) {
      if (!beforeRequired.has(name)) {
        issue(
          name in beforeProps
            ? `field "${String(name)}" became required`
            : `new required field "${String(name)}"`,
        );
      }
    }
  }
  if (before.items !== undefined) {
    compareSchema(
      context,
      `${location}[]`,
      before.items,
      after.items,
      direction,
      depth + 1,
      nextSeen,
    );
  }
}

function refOf(schema: unknown): string {
  return isObject(schema) && typeof schema.$ref === 'string' ? schema.$ref : '';
}
