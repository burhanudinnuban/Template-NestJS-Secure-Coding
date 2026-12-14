/**
 * End-to-end tests against the real infrastructure.
 *
 *   docker compose up -d && npm run migration:run && npm run seed
 *   npm run test:e2e
 */
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../app.module.js';
import { setupApp } from '../bootstrap/setup-app.js';

describe('API (e2e)', () => {
  let app: NestExpressApplication;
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

  it('logs in with HttpOnly cookies, reads the profile and logs out', async () => {
    const email = process.env.SEED_ADMIN_EMAIL;
    const password = process.env.SEED_ADMIN_PASSWORD;
    if (!email || !password) {
      throw new Error('SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD must be set (run `npm run seed`)');
    }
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
