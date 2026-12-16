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
  inUse: (userCount: number) =>
    new AppException({
      code: 'ROLE_IN_USE',
      status: HttpStatus.CONFLICT,
      messageKey: 'access.errors.roleInUse',
      args: { count: userCount },
      details: { userCount },
    }),
};
