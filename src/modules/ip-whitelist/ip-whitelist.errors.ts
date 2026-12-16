import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';

export const IpWhitelistErrors = {
  /**
   * The caller's IP is not on the allow-list. The message does NOT echo the IP or explain the
   * rules (no information for an attacker); the Request ID lets the administrator find the
   * denied address in the log.
   */
  notAllowed: () =>
    new AppException({
      code: 'IP_NOT_ALLOWED',
      status: HttpStatus.FORBIDDEN,
      messageKey: 'ip-whitelist.errors.notAllowed',
    }),
  notFound: () =>
    new AppException({
      code: 'IP_WHITELIST_NOT_FOUND',
      status: HttpStatus.NOT_FOUND,
      messageKey: 'ip-whitelist.errors.notFound',
    }),
  invalidNetwork: () =>
    new AppException({
      code: 'IP_WHITELIST_INVALID_NETWORK',
      status: HttpStatus.BAD_REQUEST,
      messageKey: 'ip-whitelist.errors.invalidNetwork',
    }),
  duplicate: () =>
    new AppException({
      code: 'IP_WHITELIST_DUPLICATE',
      status: HttpStatus.CONFLICT,
      messageKey: 'ip-whitelist.errors.duplicate',
    }),
  coveredByMaster: () =>
    new AppException({
      code: 'IP_WHITELIST_COVERED_BY_MASTER',
      status: HttpStatus.CONFLICT,
      messageKey: 'ip-whitelist.errors.coveredByMaster',
    }),
  /** The change would block the administrator's own current IP. */
  selfLockout: () =>
    new AppException({
      code: 'IP_WHITELIST_SELF_LOCKOUT',
      status: HttpStatus.CONFLICT,
      messageKey: 'ip-whitelist.errors.selfLockout',
    }),
  limitReached: (max: number) =>
    new AppException({
      code: 'IP_WHITELIST_LIMIT_REACHED',
      status: HttpStatus.CONFLICT,
      messageKey: 'ip-whitelist.errors.limitReached',
      args: { max },
    }),
  expiryInPast: () =>
    new AppException({
      code: 'IP_WHITELIST_EXPIRY_IN_PAST',
      status: HttpStatus.BAD_REQUEST,
      messageKey: 'ip-whitelist.errors.expiryInPast',
    }),
};
