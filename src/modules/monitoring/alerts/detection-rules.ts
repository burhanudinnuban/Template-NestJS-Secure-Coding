import type { AlertSeverity, AlertSubjectType } from '../entities/security-alert.entity.js';

/**
 * Rules of the security warning detector. Tune the numbers here (they are code, reviewed
 * like code). A "threshold" rule fires once per window when the count reaches the threshold;
 * an "event" rule fires on every occurrence (at most once per cooldown per subject).
 */
export interface DetectionRule {
  id: string;
  severity: AlertSeverity;
  subjectType: AlertSubjectType;
  /** Threshold rules: events per window. */
  threshold?: number;
  windowSeconds?: number;
}

export const DETECTION_RULES = {
  /** Many wrong passwords from one address (OWASP: credential brute force). */
  bruteForce: {
    id: 'auth.brute-force',
    severity: 'high',
    subjectType: 'ip',
    threshold: 10,
    windowSeconds: 600,
  },
  /** Wrong passwords for many DIFFERENT accounts from one address (password spraying). */
  passwordSpraying: {
    id: 'auth.password-spraying',
    severity: 'high',
    subjectType: 'ip',
    threshold: 5,
    windowSeconds: 600,
  },
  /** An account reached the login attempt limit. */
  accountLocked: { id: 'auth.account-locked', severity: 'medium', subjectType: 'account' },
  /** Wrong MFA codes: the attacker already knows the password. */
  mfaBruteForce: {
    id: 'auth.mfa-brute-force',
    severity: 'high',
    subjectType: 'user',
    threshold: 5,
    windowSeconds: 900,
  },
  /** An already used refresh token came back: very likely a stolen token. */
  tokenReuse: { id: 'auth.token-reuse', severity: 'critical', subjectType: 'user' },
  /** Sign-in with a recovery code (lost phone, or a stolen code). */
  recoveryCodeUsed: { id: 'auth.recovery-code-used', severity: 'low', subjectType: 'user' },
  /** Many 403 responses: probing for other users' data or admin functions (BOLA/IDOR). */
  accessDenied: {
    id: 'access.denied-burst',
    severity: 'medium',
    subjectType: 'user',
    threshold: 20,
    windowSeconds: 300,
  },
  /** Many 404 responses from one address: endpoint / id enumeration. */
  notFound: {
    id: 'recon.not-found-burst',
    severity: 'medium',
    subjectType: 'ip',
    threshold: 30,
    windowSeconds: 300,
  },
  /** An address outside the IP allow-list keeps trying. */
  blockedIp: {
    id: 'network.blocked-ip',
    severity: 'low',
    subjectType: 'ip',
    threshold: 10,
    windowSeconds: 600,
  },
  /** Rate limit hit repeatedly: automated traffic. */
  rateLimited: {
    id: 'traffic.rate-limited',
    severity: 'medium',
    subjectType: 'ip',
    threshold: 20,
    windowSeconds: 600,
  },
  /** Many server errors: an outage, or input that crashes the application. */
  errorSpike: {
    id: 'system.error-spike',
    severity: 'high',
    subjectType: 'system',
    threshold: 20,
    windowSeconds: 300,
  },
  /** The antivirus scan rejected an upload: the account (or its device) may be compromised. */
  malwareUpload: { id: 'files.malware-upload', severity: 'high', subjectType: 'user' },
  /** Privileges, MFA or the IP allow-list were changed (worth a second look). */
  sensitiveChange: { id: 'admin.sensitive-change', severity: 'medium', subjectType: 'user' },
} as const satisfies Record<string, DetectionRule>;

/** Event rules raise at most one alert update per subject in this period. */
export const EVENT_RULE_COOLDOWN_SECONDS = 300;
