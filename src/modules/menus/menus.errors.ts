import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';

export const MenuErrors = {
  notFound: () =>
    new AppException({
      code: 'MENU_NOT_FOUND',
      status: HttpStatus.NOT_FOUND,
      messageKey: 'menus.errors.notFound',
    }),
  codeTaken: () =>
    new AppException({
      code: 'MENU_CODE_TAKEN',
      status: HttpStatus.CONFLICT,
      messageKey: 'menus.errors.codeTaken',
    }),
  invalidParent: () =>
    new AppException({
      code: 'MENU_INVALID_PARENT',
      status: HttpStatus.BAD_REQUEST,
      messageKey: 'menus.errors.invalidParent',
    }),
  publicMenuRestricted: () =>
    new AppException({
      code: 'MENU_PUBLIC_RESTRICTED',
      status: HttpStatus.BAD_REQUEST,
      messageKey: 'menus.errors.publicMenuRestricted',
    }),
  systemMenuLocked: () =>
    new AppException({
      code: 'MENU_SYSTEM_LOCKED',
      status: HttpStatus.FORBIDDEN,
      messageKey: 'menus.errors.systemMenuLocked',
    }),
  hasChildren: () =>
    new AppException({
      code: 'MENU_HAS_CHILDREN',
      status: HttpStatus.CONFLICT,
      messageKey: 'menus.errors.hasChildren',
    }),
};
