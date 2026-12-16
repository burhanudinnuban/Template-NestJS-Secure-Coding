import { applyDecorators } from '@nestjs/common';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsUUID } from 'class-validator';
import { msg } from '../../../common/validation/validation-message.js';

/** Maximum number of roles per user (keeps permission checks and the UI simple). */
export const MAX_ROLES_PER_USER = 10;

/** Validation of a `roleIds` array: 1..10 unique UUIDs. */
export const IsRoleIdList = () =>
  applyDecorators(
    IsArray(msg('isArray')),
    ArrayMinSize(1, msg('arrayMinSize')),
    ArrayMaxSize(MAX_ROLES_PER_USER, msg('arrayMaxSize')),
    ArrayUnique(msg('arrayUnique')),
    IsUUID('all', msg('isUUID', { each: true })),
  );
