import { findBreakingChanges, normalizeOpenApi, type OpenApiDocument } from './openapi-contract.js';

const userSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    name: { type: 'string' },
    status: { type: 'string', enum: ['active', 'inactive'] },
    manager: { $ref: '#/components/schemas/User', nullable: true },
  },
  required: ['id', 'name', 'status'],
};
const createSchema = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    status: { type: 'string', enum: ['active', 'inactive'] },
    note: { type: 'string', nullable: true },
  },
  required: ['name'],
};

function documentWith(changes: {
  user?: object;
  create?: object;
  params?: object[];
  status?: string;
  security?: object[];
  extraPath?: boolean;
}): OpenApiDocument {
  const ok = (schema: object) => ({ content: { 'application/json': { schema } } });
  return {
    openapi: '3.0.0',
    paths: {
      '/api/v1/users': {
        get: {
          parameters: changes.params ?? [
            { name: 'search', in: 'query', required: false, schema: { type: 'string' } },
          ],
          responses: {
            [changes.status ?? '200']: ok({
              properties: { data: { type: 'array', items: { $ref: '#/components/schemas/User' } } },
            }),
          },
          security: changes.security ?? [],
        },
        post: {
          requestBody: ok({ $ref: '#/components/schemas/CreateUser' }),
          responses: { '201': ok({ $ref: '#/components/schemas/User' }) },
        },
      },
      ...(changes.extraPath === false
        ? {}
        : { '/api/v1/users/{id}': { delete: { responses: { '204': {} } } } }),
    },
    components: {
      schemas: { User: changes.user ?? userSchema, CreateUser: changes.create ?? createSchema },
    },
  };
}

const base = documentWith({});
const check = (changes: Parameters<typeof documentWith>[0]) =>
  findBreakingChanges(base, documentWith(changes));

describe('findBreakingChanges', () => {
  it('accepts identical and purely additive contracts', () => {
    expect(findBreakingChanges(base, base)).toEqual([]);
    expect(
      check({
        user: {
          ...userSchema,
          properties: { ...userSchema.properties, email: { type: 'string' } },
        },
        create: {
          ...createSchema,
          properties: { ...createSchema.properties, email: { type: 'string' } },
        },
        params: [
          { name: 'search', in: 'query', required: false, schema: { type: 'string' } },
          { name: 'page', in: 'query', required: false, schema: { type: 'number' } },
        ],
      }),
    ).toEqual([]);
  });

  it('flags removed endpoints and changed success status codes', () => {
    expect(check({ extraPath: false })).toEqual(['DELETE /api/v1/users/{id}: endpoint removed']);
    expect(check({ status: '202' })).toContain(
      'GET /api/v1/users: success status 200 no longer returned',
    );
  });

  it('flags removed, retyped or no longer guaranteed response fields', () => {
    const { name: _name, ...withoutName } = userSchema.properties;
    expect(check({ user: { ...userSchema, properties: withoutName } }).join('\n')).toMatch(
      /field "name" removed/,
    );
    expect(
      check({
        user: { ...userSchema, properties: { ...userSchema.properties, id: { type: 'number' } } },
      }).join('\n'),
    ).toMatch(/type changed from string to number/);
    expect(check({ user: { ...userSchema, required: ['id', 'status'] } }).join('\n')).toMatch(
      /"name" is no longer always present/,
    );
    expect(
      check({
        user: {
          ...userSchema,
          properties: { ...userSchema.properties, name: { type: 'string', nullable: true } },
        },
      }).join('\n'),
    ).toMatch(/name: may now be null/);
  });

  it('flags request changes that old clients cannot satisfy', () => {
    expect(check({ create: { ...createSchema, required: ['name', 'status'] } }).join('\n')).toMatch(
      /field "status" became required/,
    );
    expect(
      check({
        create: {
          ...createSchema,
          properties: { ...createSchema.properties, code: { type: 'string' } },
          required: ['name', 'code'],
        },
      }).join('\n'),
    ).toMatch(/new required field "code"/);
    const { note: _note, ...withoutNote } = createSchema.properties;
    expect(check({ create: { ...createSchema, properties: withoutNote } }).join('\n')).toMatch(
      /field "note" removed \(old clients that still send it get 400\)/,
    );
    expect(
      check({
        create: {
          ...createSchema,
          properties: { ...createSchema.properties, status: { type: 'string', enum: ['active'] } },
        },
      }).join('\n'),
    ).toMatch(/enum value\(s\) no longer accepted: inactive/);
    expect(
      check({
        create: {
          ...createSchema,
          properties: { ...createSchema.properties, note: { type: 'string' } },
        },
      }).join('\n'),
    ).toMatch(/null is no longer accepted/);
  });

  it('flags removed parameters, new required parameters and new authentication', () => {
    expect(check({ params: [] })).toContain('GET /api/v1/users: parameter "query:search" removed');
    expect(
      check({
        params: [
          { name: 'search', in: 'query', required: false, schema: { type: 'string' } },
          { name: 'tenant', in: 'query', required: true, schema: { type: 'string' } },
        ],
      }),
    ).toContain('GET /api/v1/users: new required parameter "query:tenant"');
    expect(check({ security: [{ bearer: [] }] })).toContain(
      'GET /api/v1/users: now requires authentication',
    );
  });

  it('handles recursive schemas without looping', () => {
    expect(findBreakingChanges(base, base)).toEqual([]);
  });
});

describe('normalizeOpenApi', () => {
  it('drops documentation-only keys but keeps fields with the same names', () => {
    const normalized = normalizeOpenApi({
      openapi: '3.0.0',
      info: { title: 'x' },
      paths: { '/a': { get: { summary: 's', operationId: 'A_get', responses: {} } } },
      components: {
        schemas: {
          A: {
            type: 'object',
            description: 'doc',
            properties: { description: { type: 'string', example: 'e' } },
            required: ['b', 'a'],
          },
        },
      },
    });
    expect(normalized).toEqual({
      openapi: '3.0.0',
      paths: { '/a': { get: { responses: {} } } },
      components: {
        schemas: {
          A: {
            type: 'object',
            properties: { description: { type: 'string' } },
            required: ['a', 'b'],
          },
        },
      },
    });
  });
});
