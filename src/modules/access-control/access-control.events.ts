/** Events emitted by the access-control module (other modules react with `@OnEvent`). */
export const AccessControlEvents = {
  /** A role was created, edited or deleted. */
  ROLES_CHANGED: 'access-control.roles-changed',
} as const;
