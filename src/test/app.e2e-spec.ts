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
import { DataSource } from 'typeorm';
import { AppModule } from '../app.module.js';
import { setupApp } from '../bootstrap/setup-app.js';
import { base32Decode, hotp, totpStep } from '../common/security/totp.js';
import { AccessControlService } from '../modules/access-control/access-control.service.js';
import {
  type CaptchaChallenge,
  formatSolution,
  solveChallenge,
} from '../modules/captcha/captcha.crypto.js';
import { ApiAnalyticsService } from '../modules/monitoring/analytics/api-analytics.service.js';
import { UsersService } from '../modules/users/users.service.js';

function seedCredentials(): { email: string; password: string } {
  const email = process.env.SEED_ADMIN_EMAIL;
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!email || !password) {
    throw new Error('SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD must be set (run `npm run seed`)');
  }
  return { email, password };
}

/** The code an authenticator app would show for `step` (defaults to now). */
function totpCode(secret: string, step = totpStep(Date.now())): string {
  return hotp(base32Decode(secret), step);
}

/** Solves the proof-of-work CAPTCHA like the browser does (sign-in, password reset). */
async function captcha(server: App): Promise<string> {
  const response = await request(server).get('/api/v1/captcha').expect(200);
  const challenge = response.body.data as CaptchaChallenge & { enabled: boolean };
  return challenge.enabled ? formatSolution(challenge, solveChallenge(challenge) ?? -1) : '';
}

/** Sets up MFA for the signed-in agent. Returns the step that was used and the recovery codes. */
async function enrollMfa(
  agent: ReturnType<typeof request.agent>,
  password: string,
): Promise<{ secret: string; usedStep: number; recoveryCodes: string[] }> {
  const setup = await agent.post('/api/v1/auth/mfa/setup').expect(200);
  const secret = setup.body.data.secret as string;
  const usedStep = totpStep(Date.now());
  const enabled = await agent
    .post('/api/v1/auth/mfa/enable')
    .send({ code: totpCode(secret, usedStep), currentPassword: password })
    .expect(200);
  return { secret, usedStep, recoveryCodes: enabled.body.data.recoveryCodes as string[] };
}

/** Fields of a role response used by the tests. */
interface RoleBody {
  id: string;
  code: string;
  grantsAllPermissions: boolean;
  permissions: string[];
}

describe('API (e2e)', () => {
  let app: NestExpressApplication | undefined;
  let server: App;
  /** The seeded account: signed-in superadmin (with MFA, which the role requires). */
  let superadmin: ReturnType<typeof request.agent>;
  /** Set when this run enrolled the superadmin: MFA is turned off again afterwards. */
  let enrolledSuperadminId: string | undefined;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({
      bufferLogs: true,
      rawBody: true,
    });
    setupApp(app);
    await app.init();
    server = app.getHttpServer();

    superadmin = request.agent(server);
    const { password } = seedCredentials();
    const login = await superadmin
      .post('/api/v1/auth/login')
      .set('x-captcha', await captcha(server))
      .send(seedCredentials());
    if (login.status === 202) {
      throw new Error(
        'The seeded superadmin already has MFA enabled — reset it (POST /api/v1/users/:id/mfa/reset) ' +
          'or use a fresh database for the e2e tests',
      );
    }
    expect(login.status).toBe(200);

    // The superadmin role requires MFA: no permission at all until the user has enrolled.
    const gated = await superadmin.get('/api/v1/auth/me').expect(200);
    expect(gated.body.data).toMatchObject({ mfaRequired: true, mfaEnrollmentRequired: true });
    expect(gated.body.data.permissions).toEqual([]);
    await superadmin.get('/api/v1/users').expect(403);

    await enrollMfa(superadmin, password);
    enrolledSuperadminId = gated.body.data.id as string;
  });

  afterAll(async () => {
    // Leave the seeded superadmin as it was (only when this run enrolled it).
    if (app && enrolledSuperadminId) {
      await app.get(UsersService).disableMfa(enrolledSuperadminId);
      await app.get(AccessControlService).invalidateAll();
    }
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
      .set('x-captcha', await captcha(server))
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
      .set('x-captcha', await captcha(server))
      .set('Origin', 'https://evil.example')
      .set('Sec-Fetch-Site', 'cross-site')
      .send({ email: 'a@example.com', password: 'x' })
      .expect(403);
  });

  it('serves the public menu without a session', async () => {
    const response = await request(server).get('/api/v1/menus/public').expect(200);

    const codes = (response.body.data as { code: string }[]).map((menu) => menu.code);
    expect(codes).toContain('home');
  });

  it('answers forgot-password with 202 for any address (no user enumeration)', async () => {
    await request(server)
      .post('/api/v1/auth/forgot-password')
      .set('x-captcha', await captcha(server))
      .send({ email: `nobody-${randomUUID()}@example.com` })
      .expect(202);
  });

  it('requires a single-use proof-of-work CAPTCHA on anonymous forms', async () => {
    const forgot = () => request(server).post('/api/v1/auth/forgot-password').set('x-lang', 'en');
    const body = { email: `nobody-${randomUUID()}@example.com` };

    const missing = await forgot().send(body).expect(400);
    expect(missing.body.error).toMatchObject({ code: 'CAPTCHA_REQUIRED' });

    const solution = await captcha(server);
    expect(solution).toMatch(/^v1\./);
    await forgot().set('x-captcha', solution).send(body).expect(202);
    // Each solution works once.
    const replayed = await forgot().set('x-captcha', solution).send(body).expect(400);
    expect(replayed.body.error).toMatchObject({
      code: 'CAPTCHA_INVALID',
      message: 'The security check failed or expired. Please try again.',
    });
  });

  it('enforces RBAC with a custom role end to end', async () => {
    const me = await superadmin.get('/api/v1/auth/me').expect(200);
    expect(me.body.data.permissions).toEqual(expect.arrayContaining(['roles.manage']));

    // 1. The superadmin creates a custom role that may only read files.
    const suffix = randomUUID().slice(0, 8);
    const role = await superadmin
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
    const user = await superadmin
      .post('/api/v1/users')
      .send({ email, fullName: 'E2E Viewer', password, roleIds: [roleId] })
      .expect(201);
    const userId = user.body.data.id as string;

    try {
      const viewer = request.agent(server);
      await viewer
        .post('/api/v1/auth/login')
        .set('x-captcha', await captcha(server))
        .send({ email, password })
        .expect(200);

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
      await superadmin.patch(`/api/v1/roles/${roleId}`).send({ permissions: [] }).expect(200);
      await viewer.get('/api/v1/files').expect(403);

      // A role that is still assigned cannot be deleted.
      await superadmin.delete(`/api/v1/roles/${roleId}`).expect(409);
    } finally {
      await superadmin.delete(`/api/v1/users/${userId}`).expect(204);
      await superadmin.delete(`/api/v1/roles/${roleId}`).expect(204);
    }
  });

  it('keeps system configuration for the superadmin; the admin runs the application flow', async () => {
    const reserved = ['roles.read', 'roles.manage', 'ip-whitelist.read', 'ip-whitelist.manage'];

    // 1. The seeded account is the superadmin: every permission.
    const me = await superadmin.get('/api/v1/auth/me').expect(200);
    const superadminId = me.body.data.id as string;
    expect(me.body.data.roles).toEqual([expect.objectContaining({ code: 'superadmin' })]);
    expect(me.body.data.permissions).toEqual(expect.arrayContaining(reserved));

    const roles = (await superadmin.get('/api/v1/roles').expect(200)).body.data as RoleBody[];
    const superadminRole = roles.find((role) => role.code === 'superadmin');
    const adminRole = roles.find((role) => role.code === 'admin');
    if (!superadminRole || !adminRole) {
      throw new Error('The superadmin and admin system roles must exist (run the migrations)');
    }
    expect(superadminRole.grantsAllPermissions).toBe(true);
    expect(adminRole.grantsAllPermissions).toBe(false);
    expect(adminRole.permissions).toEqual(expect.arrayContaining(['users.update', 'menus.manage']));
    expect(adminRole.permissions).not.toEqual(expect.arrayContaining([reserved[0]]));

    const catalog = await superadmin.get('/api/v1/permissions').expect(200);
    const flags = new Map(
      (catalog.body.data as { permissions: { code: string; superadminOnly: boolean }[] }[])
        .flatMap((group) => group.permissions)
        .map((permission) => [permission.code, permission.superadminOnly]),
    );
    expect(flags.get('ip-whitelist.manage')).toBe(true);
    expect(flags.get('users.update')).toBe(false);

    // 2. Superadmin-only permissions cannot be given away, not even by the superadmin.
    const suffix = randomUUID().slice(0, 8);
    const refused = await superadmin
      .post('/api/v1/roles')
      .send({ code: `e2e-ops-${suffix}`, name: 'E2E Ops', permissions: ['ip-whitelist.manage'] })
      .expect(422);
    expect(refused.body.error.code).toBe('ROLE_PERMISSION_RESERVED');
    await superadmin
      .patch(`/api/v1/roles/${adminRole.id}`)
      .send({ permissions: [...adminRole.permissions, 'roles.manage'] })
      .expect(422);
    const mfaOff = await superadmin
      .patch(`/api/v1/roles/${superadminRole.id}`)
      .send({ mfaRequired: false })
      .expect(403);
    expect(mfaOff.body.error.code).toBe('ROLE_MFA_LOCKED');

    // 3. An admin (MFA required as well)...
    const password = `E2e-${randomUUID()}-Aa1!`;
    const email = `e2e-admin-${suffix}@example.com`;
    const created = await superadmin
      .post('/api/v1/users')
      .send({ email, fullName: 'E2E Admin', password, roleIds: [adminRole.id] })
      .expect(201);
    const adminId = created.body.data.id as string;
    try {
      const admin = request.agent(server);
      await admin
        .post('/api/v1/auth/login')
        .set('x-captcha', await captcha(server))
        .send({ email, password })
        .expect(200);
      await admin.get('/api/v1/users').expect(403);
      await enrollMfa(admin, password);

      // ...runs the application flow...
      await admin.get('/api/v1/users').expect(200);
      await admin.get('/api/v1/menus').expect(200);
      await admin.get('/api/v1/files').expect(200);
      const assignable = await admin.get('/api/v1/roles/assignable').expect(200);
      const codes = (assignable.body.data as { code: string }[]).map((role) => role.code);
      expect(codes).toEqual(expect.arrayContaining(['admin', 'user']));
      expect(codes).not.toContain('superadmin');

      // ...but cannot touch the system configuration...
      await admin.get('/api/v1/roles').expect(403);
      await admin.post('/api/v1/roles').send({ code: 'x', name: 'x', permissions: [] }).expect(403);
      await admin.get('/api/v1/ip-whitelist').expect(403);
      await admin.get('/api/v1/integrations/status').expect(403);
      const navigation = await admin.get('/api/v1/menus/navigation').expect(200);
      const menuCodes = JSON.stringify(navigation.body.data);
      expect(menuCodes).not.toContain('"ip-whitelist"');
      expect(menuCodes).not.toContain('"roles"');

      // ...nor create, edit, deactivate or reset a superadmin.
      const escalation = await admin
        .post('/api/v1/users')
        .send({
          email: `e2e-esc-${suffix}@example.com`,
          fullName: 'Escalation',
          password,
          roleIds: [superadminRole.id],
        })
        .expect(403);
      expect(escalation.body.error.code).toBe('ACCESS_EXCEEDS_OWN_PRIVILEGES');
      await admin
        .patch(`/api/v1/users/${adminId}`)
        .send({ roleIds: [superadminRole.id] })
        .expect(403);
      await admin.patch(`/api/v1/users/${superadminId}`).send({ isActive: false }).expect(403);
      await admin.post(`/api/v1/users/${superadminId}/mfa/reset`).expect(403);
      await admin.delete(`/api/v1/users/${superadminId}`).expect(403);
      const self = await superadmin.get(`/api/v1/users/${adminId}`).expect(200);
      expect(self.body.data.roles).toEqual([expect.objectContaining({ code: 'admin' })]);
    } finally {
      await superadmin.delete(`/api/v1/users/${adminId}`).expect(204);
    }
  });

  /** Creates a user with the default role; returns its credentials and id. */
  async function createUser(): Promise<{ id: string; email: string; password: string }> {
    const email = `e2e-${randomUUID().slice(0, 8)}@example.com`;
    const password = `E2e-${randomUUID()}-Aa1!`;
    const user = await superadmin
      .post('/api/v1/users')
      .send({ email, fullName: 'E2E User', password })
      .expect(201);
    return { id: user.body.data.id as string, email, password };
  }

  it('logs in with HttpOnly cookies, reads the profile and logs out', async () => {
    const { id, email, password } = await createUser();
    try {
      const agent = request.agent(server);

      const login = await agent
        .post('/api/v1/auth/login')
        .set('x-captcha', await captcha(server))
        .send({ email, password })
        .expect(200);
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
    } finally {
      await superadmin.delete(`/api/v1/users/${id}`).expect(204);
    }
  });

  it('signs in with two-factor authentication (TOTP and recovery code)', async () => {
    const { id, email, password } = await createUser();
    try {
      const user = request.agent(server);
      await user
        .post('/api/v1/auth/login')
        .set('x-captcha', await captcha(server))
        .send({ email, password })
        .expect(200);
      const { secret, usedStep, recoveryCodes } = await enrollMfa(user, password);
      expect(recoveryCodes).toHaveLength(10);

      // 1. The password alone only opens a short-lived challenge — no session yet.
      const device = request.agent(server);
      const login = await device
        .post('/api/v1/auth/login')
        .set('x-captcha', await captcha(server))
        .send({ email, password })
        .expect(202);
      expect(login.body.data).toEqual({ mfaRequired: true, expiresIn: 300 });
      const cookies = login.headers['set-cookie'] as unknown as string[];
      expect(cookies).toHaveLength(1);
      expect(cookies[0]).toMatch(
        /^mfa_challenge=[\w-]{43};.*Path=\/api\/v1\/auth\/login\/mfa;.*HttpOnly;.*SameSite=Strict/,
      );
      await device.get('/api/v1/auth/me').expect(401);

      // 2. A wrong code and the (already used) enrolment code are refused.
      const wrong = totpCode(secret, usedStep + 5);
      await device.post('/api/v1/auth/login/mfa').send({ code: wrong }).expect(400);
      const replay = await device
        .post('/api/v1/auth/login/mfa')
        .send({ code: totpCode(secret, usedStep) })
        .expect(400);
      expect(replay.body.error.code).toBe('AUTH_MFA_INVALID_CODE');

      // 3. A fresh code completes the sign-in; the challenge cannot be used again.
      const challengeCookie = (cookies[0] ?? '').split(';')[0] ?? '';
      const nextStep = Math.max(usedStep + 1, totpStep(Date.now()));
      await device
        .post('/api/v1/auth/login/mfa')
        .send({ code: totpCode(secret, nextStep) })
        .expect(200);
      const me = await device.get('/api/v1/auth/me').expect(200);
      expect(me.body.data.mfaEnabled).toBe(true);
      await request(server)
        .post('/api/v1/auth/login/mfa')
        .set('Cookie', challengeCookie)
        .send({ code: totpCode(secret, nextStep + 1) })
        .expect(401);

      // 4. A recovery code works once instead of the app.
      const other = request.agent(server);
      await other
        .post('/api/v1/auth/login')
        .set('x-captcha', await captcha(server))
        .send({ email, password })
        .expect(202);
      await other
        .post('/api/v1/auth/login/mfa')
        .send({ code: (recoveryCodes[0] ?? '').toLowerCase() })
        .expect(200);
      const status = await other.get('/api/v1/auth/mfa').expect(200);
      expect(status.body.data).toEqual({
        enabled: true,
        required: false,
        recoveryCodesRemaining: 9,
      });

      // 5. An administrator can reset it (lost phone): every session of the user ends.
      await superadmin.post(`/api/v1/users/${id}/mfa/reset`).expect(204);
      await other.get('/api/v1/auth/me').expect(401);
      const reset = await superadmin.get(`/api/v1/users/${id}`).expect(200);
      expect(reset.body.data.mfaEnabled).toBe(false);
    } finally {
      await superadmin.delete(`/api/v1/users/${id}`).expect(204);
    }
  });

  it('keeps a tamper-evident audit trail that can be filtered, verified and exported', async () => {
    const { id } = await createUser();
    try {
      // 1. Filter by target: the creation is there, sealed, with the actor's name.
      const list = await superadmin
        .get('/api/v1/audit-logs')
        .query({ action: 'user.created', targetType: 'user', targetId: id })
        .expect(200);
      expect(list.body.data).toHaveLength(1);
      expect(list.body.data[0]).toMatchObject({
        action: 'user.created',
        targetId: id,
        sealed: true,
        actor: { email: seedCredentials().email, deleted: false },
      });

      // 2. Audit records cannot be changed, not even with direct database access.
      const dataSource = app?.get(DataSource);
      await expect(
        dataSource?.query(`UPDATE "audit_logs" SET "action" = 'tampered' WHERE "target_id" = $1`, [
          id,
        ]),
      ).rejects.toThrow(/append-only/);
      await expect(
        dataSource?.query(`DELETE FROM "audit_logs" WHERE "target_id" = $1`, [id]),
      ).rejects.toThrow(/append-only/);

      // 3. The chain verifies.
      const integrity = await superadmin.get('/api/v1/audit-logs/integrity').expect(200);
      expect(integrity.body.data).toMatchObject({ valid: true, firstBrokenRecord: null });
      expect(integrity.body.data.sealedRecords).toBeGreaterThan(0);
      expect(integrity.body.data.headHash).toMatch(/^[0-9a-f]{64}$/);

      // 4. CSV export (spreadsheet-safe), which is itself audited.
      const csv = await superadmin
        .get('/api/v1/audit-logs/export')
        .query({ targetType: 'user', targetId: id })
        .expect(200);
      expect(csv.headers['content-type']).toMatch(/^text\/csv/);
      expect(csv.headers['content-disposition']).toMatch(/^attachment; filename="audit-logs-/);
      const lines = csv.text
        .replace(/^\uFEFF/, '')
        .trim()
        .split('\r\n');
      expect(lines[0]).toBe(
        '"createdAt","action","actorEmail","actorId","targetType","targetId","ip","userAgent",' +
          '"requestId","metadata","sealed"',
      );
      expect(lines.some((line) => line.includes('"user.created"'))).toBe(true);
      const exported = await superadmin
        .get('/api/v1/audit-logs')
        .query({ action: 'audit.exported', limit: 1 })
        .expect(200);
      expect(exported.body.data[0].metadata).toMatchObject({ filter: { targetId: id } });
    } finally {
      await superadmin.delete(`/api/v1/users/${id}`).expect(204);
    }
  });

  it('reports API traffic by route template', async () => {
    const marker = randomUUID();
    await superadmin.get(`/api/v1/users/${marker}`).expect(404);
    await request(server).get(`/api/v1/no-such-endpoint/${marker}`).expect(404);
    await app?.get(ApiAnalyticsService).flush();

    const report = await superadmin.get('/api/v1/analytics/api-traffic').expect(200);
    const data = report.body.data as {
      interval: string;
      overview: { total: number };
      timeseries: unknown[];
      endpoints: { method: string; route: string }[];
      statusCodes: { statusCode: number }[];
    };
    expect(data.interval).toBe('hour');
    expect(data.overview.total).toBeGreaterThan(0);
    expect(data.timeseries.length).toBeGreaterThanOrEqual(24);
    expect(data.endpoints.length).toBeGreaterThan(0);
    expect(data.statusCodes.map((row) => row.statusCode)).toContain(404);

    // Stored by route template: raw URLs (which may carry ids or tokens) never are.
    const stored: { route: string }[] =
      (await app
        ?.get(DataSource)
        .query(`SELECT DISTINCT "route" FROM "api_request_logs" WHERE "status_code" = 404`)) ?? [];
    expect(stored.map((row) => row.route)).toEqual(
      expect.arrayContaining(['/api/v1/users/:id', '(unmatched)']),
    );
    expect(JSON.stringify(stored)).not.toContain(marker);
    expect(JSON.stringify(data)).not.toContain(marker);

    const invalid = await superadmin
      .get('/api/v1/analytics/api-traffic')
      .query({ from: '2026-01-10T00:00:00Z', to: '2026-01-01T00:00:00Z' })
      .expect(400);
    expect(invalid.body.error.code).toBe('MONITORING_INVALID_RANGE');
  });

  it('raises a security alert on refresh-token reuse and lets an administrator handle it', async () => {
    const { id, email, password } = await createUser();
    try {
      const victim = request.agent(server);
      const login = await victim
        .post('/api/v1/auth/login')
        .set('x-captcha', await captcha(server))
        .send({ email, password })
        .expect(200);
      // Ordinary users cannot see alerts.
      await victim.get('/api/v1/security-alerts').expect(403);

      // 1. A refresh token is used twice (the second time by a thief).
      const stolen = (login.headers['set-cookie'] as unknown as string[])
        .find((cookie) => cookie.startsWith('refresh_token='))
        ?.split(';')[0];
      expect(stolen).toBeDefined();
      await victim.post('/api/v1/auth/refresh').expect(200);
      await request(server)
        .post('/api/v1/auth/refresh')
        .set('Cookie', stolen ?? '')
        .expect(401);

      // 2. The detector raises a critical alert (asynchronously, after the audit record).
      const alert = await vi.waitFor(
        async () => {
          const alerts = await superadmin
            .get('/api/v1/security-alerts')
            .query({ rule: 'auth.token-reuse', subject: id })
            .expect(200);
          expect(alerts.body.data).toHaveLength(1);
          return alerts.body.data[0] as { id: string };
        },
        { timeout: 5_000, interval: 100 },
      );
      expect(alert).toMatchObject({ severity: 'critical', status: 'open', subjectLabel: email });
      const summary = await superadmin.get('/api/v1/security-alerts/summary').expect(200);
      expect(summary.body.data.bySeverity.critical).toBeGreaterThan(0);

      // 3. Reuse ends every session of the user.
      await victim.get('/api/v1/auth/me').expect(401);

      // 4. open -> acknowledged -> resolved; a resolved alert stays closed.
      const alertUrl = `/api/v1/security-alerts/${alert.id}`;
      await superadmin.patch(alertUrl).send({ status: 'acknowledged' }).expect(200);
      const repeated = await superadmin
        .patch(alertUrl)
        .send({ status: 'acknowledged' })
        .expect(409);
      expect(repeated.body.error.code).toBe('SECURITY_ALERT_STATUS_UNCHANGED');
      const resolved = await superadmin
        .patch(alertUrl)
        .send({ status: 'resolved', note: 'Session revoked, user informed.' })
        .expect(200);
      expect(resolved.body.data).toMatchObject({
        status: 'resolved',
        note: 'Session revoked, user informed.',
        handledByName: expect.any(String),
      });
      await superadmin.patch(alertUrl).send({ status: 'acknowledged' }).expect(409);
      await superadmin.patch(alertUrl).send({ status: 'open' }).expect(400);
    } finally {
      await superadmin.delete(`/api/v1/users/${id}`).expect(204);
    }
  });
});
