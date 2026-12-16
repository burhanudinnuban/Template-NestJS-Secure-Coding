import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SecurityAlertsController } from './alerts/security-alerts.controller.js';
import { SecurityAlertsService } from './alerts/security-alerts.service.js';
import { SecurityDetectorService } from './alerts/security-detector.service.js';
import { ApiAnalyticsController } from './analytics/api-analytics.controller.js';
import { ApiAnalyticsService } from './analytics/api-analytics.service.js';
import { ApiRequestLog } from './entities/api-request-log.entity.js';
import { SecurityAlert } from './entities/security-alert.entity.js';
import { AuditRecordedListener } from './listeners/audit-recorded.listener.js';
import { MONITORING_QUEUE, MonitoringProcessor } from './monitoring.processor.js';
import { RequestTrackingMiddleware } from './request-tracking.middleware.js';

/**
 * Monitoring: API traffic analytics and the security warning detector (alerts).
 * The audit trail itself lives in the global AuditModule.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([ApiRequestLog, SecurityAlert]),
    BullModule.registerQueue({ name: MONITORING_QUEUE }),
  ],
  controllers: [ApiAnalyticsController, SecurityAlertsController],
  providers: [
    ApiAnalyticsService,
    SecurityAlertsService,
    SecurityDetectorService,
    RequestTrackingMiddleware,
    AuditRecordedListener,
    MonitoringProcessor,
  ],
  // The middleware is registered in setup-app.ts (before every other middleware).
  exports: [RequestTrackingMiddleware],
})
export class MonitoringModule {}
