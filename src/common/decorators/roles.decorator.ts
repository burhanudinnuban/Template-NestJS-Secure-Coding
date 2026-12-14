import { SetMetadata } from '@nestjs/common';
import type { Role } from '../enums/role.enum.js';

export const ROLES_KEY = 'auth:roles';

/**
 * Restricts a route (or controller) to the given roles.
 *
 * @example
 *   @Roles(Role.ADMIN)
 *   @Delete(':id')
 *   remove() {}
 */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
