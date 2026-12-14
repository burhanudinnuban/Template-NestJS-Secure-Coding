import { notificationConfig } from './notification.config.js';

/** Runs the config factory against a temporary environment. */
function loadWith(env: Record<string, string | undefined>) {
  const original = { ...process.env };
  Object.assign(process.env, env);
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) {
      delete process.env[key];
    }
  }
  try {
    return notificationConfig();
  } finally {
    process.env = original;
  }
}

describe('notification config (per-integration env validation)', () => {
  it('defaults to the log driver', () => {
    expect(loadWith({ NOTIFICATION_DRIVER: undefined })).toEqual({ driver: 'log' });
  });

  it('requires URL and secret for the webhook driver — without printing values', () => {
    expect(() =>
      loadWith({ NOTIFICATION_DRIVER: 'webhook', NOTIFICATION_WEBHOOK_SECRET: 'short-secret' }),
    ).toThrow(/Invalid integration "notification" configuration/);

    try {
      loadWith({ NOTIFICATION_DRIVER: 'webhook', NOTIFICATION_WEBHOOK_SECRET: 'short-secret' });
    } catch (error) {
      expect((error as Error).message).not.toContain('short-secret');
    }
  });

  it('accepts a complete webhook configuration', () => {
    expect(
      loadWith({
        NOTIFICATION_DRIVER: 'webhook',
        NOTIFICATION_WEBHOOK_URL: 'https://hooks.example.com/app',
        NOTIFICATION_WEBHOOK_SECRET: 's'.repeat(40),
      }),
    ).toEqual({
      driver: 'webhook',
      webhookUrl: 'https://hooks.example.com/app',
      webhookSecret: 's'.repeat(40),
    });
  });
});
