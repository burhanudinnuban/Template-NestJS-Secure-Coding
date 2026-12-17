import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { AuditEvents, AuditRecordedEvent } from '#modules/audit/audit.events.js';
import { SecurityDetectorService } from '../alerts/security-detector.service.js';

/** Every audit record goes through the warning detector (failed logins, token reuse...). */
@Injectable()
export class AuditRecordedListener {
  constructor(private readonly detector: SecurityDetectorService) {}

  @OnEvent(AuditEvents.RECORDED)
  handle(event: AuditRecordedEvent): Promise<void> {
    return this.detector.onAudit(event);
  }
}
