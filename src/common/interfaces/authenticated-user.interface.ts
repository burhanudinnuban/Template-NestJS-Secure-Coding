import type { Role } from '../enums/role.enum.js';

/** The identity attached to `request.user` by `JwtAuthGuard`. */
export interface AuthenticatedUser {
  id: string;
  role: Role;
  sessionId: string;
}
