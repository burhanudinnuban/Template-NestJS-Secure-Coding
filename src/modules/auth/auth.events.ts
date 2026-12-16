/** Events emitted by the auth module (other modules react with `@OnEvent`). */
export const AuthEvents = {
  PASSWORD_RESET_REQUESTED: 'auth.password-reset-requested',
} as const;

/**
 * Carries the one-time reset token to the notification integration, which e-mails the link.
 * In-process only — never log or persist this event.
 */
export class PasswordResetRequestedEvent {
  constructor(
    readonly userId: string,
    readonly email: string,
    readonly fullName: string,
    readonly language: string,
    readonly token: string,
    readonly expiresInMinutes: number,
  ) {}
}
