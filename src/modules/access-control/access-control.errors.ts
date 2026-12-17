import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';

export const AccessControlErrors = {
  exceedsOwnPrivileges: () =>
    new AppException({
      code: 'ACCESS_EXCEEDS_OWN_PRIVILEGES',
      status: HttpStatus.FORBIDDEN,
      messageKey: 'access.errors.exceedsOwnPrivileges',
    }),
};

export const RoleErrors = {
  notFound: () =>
    new AppException({
      code: 'ROLE_NOT_FOUND',
      status: HttpStatus.NOT_FOUND,
      messageKey: 'access.errors.roleNotFound',
    }),
  codeTaken: () =>
    new AppException({
      code: 'ROLE_CODE_TAKEN',
      status: HttpStatus.CONFLICT,
      messageKey: 'access.errors.roleCodeTaken',
    }),
  systemRoleLocked: () =>
    new AppException({
      code: 'ROLE_SYSTEM_LOCKED',
      status: HttpStatus.FORBIDDEN,
      messageKey: 'access.errors.systemRoleLocked',
    }),
  /** Superadmin-only permissions cannot be given to any other role. */
  permissionReserved: (permissions: readonly string[]) =>
    new AppException({
      code: 'ROLE_PERMISSION_RESERVED',
      status: HttpStatus.UNPROCESSABLE_ENTITY,
      messageKey: 'access.errors.permissionReserved',
      details: { permissions: [...permissions] },
    }),
  /** Two-factor authentication cannot be switched off for the superadmin role. */
  mfaLocked: () =>
    new AppException({
      code: 'ROLE_MFA_LOCKED',
      status: HttpStatus.FORBIDDEN,
      messageKey: 'access.errors.mfaLocked',
    }),
  inUse: (userCount: number) =>
    new AppException({
      code: 'ROLE_IN_USE',
      status: HttpStatus.CONFLICT,
      messageKey: 'access.errors.roleInUse',
      args: { count: userCount },
      details: { userCount },
    }),
};
