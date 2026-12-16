import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';

/** All business errors of the users module, in one place. */
export const UserErrors = {
  notFound: () =>
    new AppException({
      code: 'USER_NOT_FOUND',
      status: HttpStatus.NOT_FOUND,
      messageKey: 'users.errors.notFound',
    }),
  emailTaken: () =>
    new AppException({
      code: 'USER_EMAIL_TAKEN',
      status: HttpStatus.CONFLICT,
      messageKey: 'users.errors.emailTaken',
    }),
  cannotChangeOwnAccess: () =>
    new AppException({
      code: 'USER_CANNOT_CHANGE_OWN_ACCESS',
      status: HttpStatus.FORBIDDEN,
      messageKey: 'users.errors.cannotChangeOwnAccess',
    }),
  mfaNotEnabled: () =>
    new AppException({
      code: 'USER_MFA_NOT_ENABLED',
      status: HttpStatus.CONFLICT,
      messageKey: 'users.errors.mfaNotEnabled',
    }),
  cannotResetOwnMfa: () =>
    new AppException({
      code: 'USER_CANNOT_RESET_OWN_MFA',
      status: HttpStatus.FORBIDDEN,
      messageKey: 'users.errors.cannotResetOwnMfa',
    }),
};
