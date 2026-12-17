import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { UserAccessChangedEvent, UserEvents } from '#modules/users/events/user.events.js';
import { SessionService } from '../services/session.service.js';

/**
 * When a user's access changes (role change, deactivation, deletion) all their sessions
 * are revoked immediately, so old tokens cannot keep the old privileges.
 *
 * `suppressErrors: false` -> if revocation fails, the triggering request fails too.
 */
@Injectable()
export class UserAccessChangedListener {
  constructor(private readonly sessionService: SessionService) {}

  @OnEvent(UserEvents.ACCESS_CHANGED, { suppressErrors: false })
  async handle(event: UserAccessChangedEvent): Promise<void> {
    await this.sessionService.revokeAllForUser(event.userId);
  }
}
