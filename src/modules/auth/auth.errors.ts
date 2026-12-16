import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';

export const AuthErrors = {
  /** Same error for "unknown e-mail" and "wrong password" (prevents user enumeration). */
  invalidCredentials: () =>
    new AppException({
      code: 'AUTH_INVALID_CREDENTIALS',
      status: HttpStatus.UNAUTHORIZED,
      messageKey: 'auth.errors.invalidCredentials',
    }),
  accountLocked: (retryAfterSeconds: number) =>
    new AppException({
      code: 'AUTH_ACCOUNT_LOCKED',
      status: HttpStatus.TOO_MANY_REQUESTS,
      messageKey: 'auth.errors.accountLocked',
      args: { minutes: Math.max(1, Math.ceil(retryAfterSeconds / 60)) },
      details: { retryAfterSeconds },
    }),
  accountInactive: () =>
    new AppException({
      code: 'AUTH_ACCOUNT_INACTIVE',
      status: HttpStatus.FORBIDDEN,
      messageKey: 'auth.errors.accountInactive',
    }),
  sessionExpired: () =>
    new AppException({
      code: 'AUTH_SESSION_EXPIRED',
      status: HttpStatus.UNAUTHORIZED,
      messageKey: 'auth.errors.sessionExpired',
    }),
  invalidCurrentPassword: () =>
    new AppException({
      code: 'AUTH_INVALID_CURRENT_PASSWORD',
      status: HttpStatus.BAD_REQUEST,
      messageKey: 'auth.errors.invalidCurrentPassword',
    }),
  passwordUnchanged: () =>
    new AppException({
      code: 'AUTH_PASSWORD_UNCHANGED',
      status: HttpStatus.BAD_REQUEST,
      messageKey: 'auth.errors.passwordUnchanged',
    }),
  resetTokenInvalid: () =>
    new AppException({
      code: 'AUTH_RESET_TOKEN_INVALID',
      status: HttpStatus.BAD_REQUEST,
      messageKey: 'auth.errors.resetTokenInvalid',
    }),
  sessionNotFound: () =>
    new AppException({
      code: 'AUTH_SESSION_NOT_FOUND',
      status: HttpStatus.NOT_FOUND,
      messageKey: 'auth.errors.sessionNotFound',
    }),

  // ---------- Two-factor authentication ----------

  /** The sign-in step after the password expired, was used up, or never existed. */
  mfaChallengeExpired: () =>
    new AppException({
      code: 'AUTH_MFA_CHALLENGE_EXPIRED',
      status: HttpStatus.UNAUTHORIZED,
      messageKey: 'auth.errors.mfaChallengeExpired',
    }),
  mfaInvalidCode: () =>
    new AppException({
      code: 'AUTH_MFA_INVALID_CODE',
      status: HttpStatus.BAD_REQUEST,
      messageKey: 'auth.errors.mfaInvalidCode',
    }),
  mfaAlreadyEnabled: () =>
    new AppException({
      code: 'AUTH_MFA_ALREADY_ENABLED',
      status: HttpStatus.CONFLICT,
      messageKey: 'auth.errors.mfaAlreadyEnabled',
    }),
  mfaNotEnabled: () =>
    new AppException({
      code: 'AUTH_MFA_NOT_ENABLED',
      status: HttpStatus.CONFLICT,
      messageKey: 'auth.errors.mfaNotEnabled',
    }),
  mfaSetupExpired: () =>
    new AppException({
      code: 'AUTH_MFA_SETUP_EXPIRED',
      status: HttpStatus.BAD_REQUEST,
      messageKey: 'auth.errors.mfaSetupExpired',
    }),
  mfaRequiredByRole: () =>
    new AppException({
      code: 'AUTH_MFA_REQUIRED_BY_ROLE',
      status: HttpStatus.CONFLICT,
      messageKey: 'auth.errors.mfaRequiredByRole',
    }),
};
