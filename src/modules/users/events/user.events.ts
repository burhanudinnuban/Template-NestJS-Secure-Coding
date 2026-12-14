/**
 * Domain events of the users module. Other modules react to them with `@OnEvent(...)`
 * instead of being called directly — this keeps modules decoupled.
 */
export const UserEvents = {
  CREATED: 'user.created',
  /** Role changed, account deactivated or deleted: existing sessions must be revoked. */
  ACCESS_CHANGED: 'user.access-changed',
} as const;

export class UserCreatedEvent {
  constructor(
    readonly userId: string,
    readonly email: string,
    readonly fullName: string,
    readonly language: string,
  ) {}
}

export class UserAccessChangedEvent {
  constructor(
    readonly userId: string,
    readonly reason: 'role-changed' | 'deactivated' | 'deleted' | 'password-changed',
  ) {}
}
