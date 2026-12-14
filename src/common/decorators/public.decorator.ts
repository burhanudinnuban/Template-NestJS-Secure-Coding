import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'auth:isPublic';

/**
 * Marks a route (or controller) as accessible WITHOUT authentication.
 *
 * Every route is protected by default (secure by default). Use this decorator
 * deliberately and only for endpoints that must be public (login, health, ...).
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
