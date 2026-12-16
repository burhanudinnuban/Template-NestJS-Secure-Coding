/**
 * End-to-end tests against the real infrastructure.
 *
 *   docker compose up -d && npm run migration:run && npm run seed
 *   npm run test:e2e
 */
import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../app.module.js';
import { setupApp } from '../bootstrap/setup-app.js';

describe('API (e2e)', () => {
  let app: NestExpressApplication | undefined;
  let server: App;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({
      bufferLogs: true,
      rawBody: true,
    });
    setupApp(app);
    await app.init();
    server = app.getHttpServer();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('GET /api/health/live responds and sets security headers', async () => {
    const response = await request(server).get('/api/health/live').expect(200);

    expect(response.body).toEqual({ status: 'ok' });
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-request-id']).toBeDefined();
    expect(response.headers['x-powered-by']).toBeUndefined();
  });

  it('rejects unauthenticated requests with a translated error envelope', async () => {
    const response = await request(server).get('/api/v1/users').set('x-lang', 'en').expect(401);

    expect(response.body).toMatchObject({
      success: false,
      error: { code: 'UNAUTHORIZED', message: 'Please sign in first.' },
    });
  });

  it('validates the body and rejects unknown properties (mass assignment)', async () => {
    const response = await request(server)
      .post('/api/v1/auth/login')
      .set('x-lang', 'en')
      .send({ email: 'not-an-email', password: 'x', role: 'admin' })
      .expect(400);

    expect(response.body.error.code).toBe('VALIDATION_FAILED');
    const fields = (response.body.error.details as { field: string }[]).map((d) => d.field);
    expect(fields).toEqual(expect.arrayContaining(['email', 'role']));
  });

  it('blocks cross-site state-changing requests (CSRF protection)', async () => {
    await request(server)
      .post('/api/v1/auth/login')
      .set('Origin', 'https://evil.example')
      .set('Sec-Fetch-Site', 'cross-site')
      .send({ email: 'a@example.com', password: 'x' })
      .expect(403);
  });

  function adminCredentials(): { email: string; password: string } {
    const email = process.env.SEED_ADMIN_EMAIL;
    const password = process.env.SEED_ADMIN_PASSWORD;
    if (!email || !password) {
      throw new Error('SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD must be set (run `npm run seed`)');
    }
    return { email, password };
  }

  it('serves the public menu without a session', async () => {
    const response = await request(server).get('/api/v1/menus/public').expect(200);

    const codes = (response.body.data as { code: string }[]).map((menu) => menu.code);
    expect(codes).toContain('home');
  });

  it('answers forgot-password with 202 for any address (no user enumeration)', async () => {
    await request(server)
      .post('/api/v1/auth/forgot-password')
      .send({ email: `nobody-${randomUUID()}@example.com` })
      .expect(202);
  });

  it('enforces RBAC with a custom role end to end', async () => {
    const admin = request.agent(server);
    await admin.post('/api/v1/auth/login').send(adminCredentials()).expect(200);

    const me = await admin.get('/api/v1/auth/me').expect(200);
    expect(me.body.data.permissions).toEqual(expect.arrayContaining(['roles.manage']));

    // 1. Admin creates a custom role that may only read files.
    const suffix = randomUUID().slice(0, 8);
    const role = await admin
      .post('/api/v1/roles')
      .send({
        code: `e2e-viewer-${suffix}`,
        name: `E2E Viewer ${suffix}`,
        permissions: ['files.read'],
      })
      .expect(201);
    const roleId = role.body.data.id as string;

    // 2. ...and a user with only that role.
    const password = `E2e-${randomUUID()}-Aa1!`;
    const email = `e2e-${suffix}@example.com`;
    const user = await admin
      .post('/api/v1/users')
      .send({ email, fullName: 'E2E Viewer', password, roleIds: [roleId] })
      .expect(201);
    const userId = user.body.data.id as string;

    try {
      const viewer = request.agent(server);
      await viewer.post('/api/v1/auth/login').send({ email, password }).expect(200);

      // Allowed by the role, denied everything else.
      await viewer.get('/api/v1/files').expect(200);
      await viewer.get('/api/v1/users').expect(403);
      await viewer.get('/api/v1/roles').expect(403);
      await viewer
        .post('/api/v1/roles')
        .send({ code: 'x', name: 'x', permissions: [] })
        .expect(403);

      // The navigation only contains what the user may open.
      const navigation = await viewer.get('/api/v1/menus/navigation').expect(200);
      const codes = (navigation.body.data as { code: string }[]).map((menu) => menu.code);
      expect(codes).toEqual(expect.arrayContaining(['dashboard', 'files']));
      expect(codes).not.toContain('administration');

      // Removing the permission takes effect on the next request (no re-login needed).
      await admin.patch(`/api/v1/roles/${roleId}`).send({ permissions: [] }).expect(200);
      await viewer.get('/api/v1/files').expect(403);

      // A role that is still assigned cannot be deleted.
      await admin.delete(`/api/v1/roles/${roleId}`).expect(409);
    } finally {
      await admin.delete(`/api/v1/users/${userId}`).expect(204);
      await admin.delete(`/api/v1/roles/${roleId}`).expect(204);
    }
  });

  it('logs in with HttpOnly cookies, reads the profile and logs out', async () => {
    const { email, password } = adminCredentials();
    const agent = request.agent(server);

    const login = await agent.post('/api/v1/auth/login').send({ email, password }).expect(200);
    const cookies = login.headers['set-cookie'] as unknown as string[];
    expect(cookies).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^access_token=.+HttpOnly/),
        expect.stringMatching(/^refresh_token=.+Path=\/api\/v1\/auth.+HttpOnly/),
      ]),
    );
    expect(JSON.stringify(login.body)).not.toContain('passwordHash');

    await agent.get('/api/v1/auth/me').expect(200);
    await agent.post('/api/v1/auth/logout').expect(204);
    await agent.get('/api/v1/auth/me').expect(401);
  });
});
