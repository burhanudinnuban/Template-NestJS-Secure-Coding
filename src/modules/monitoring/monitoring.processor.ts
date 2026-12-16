import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { ApiAnalyticsService } from './analytics/api-analytics.service.js';

export const MONITORING_QUEUE = 'monitoring';
const PURGE_JOB = 'purge-api-request-logs';

/**
 * Maintenance jobs. A BullMQ job scheduler runs them once per period across ALL instances
 * (no duplicate work when the API is scaled out).
 */
@Processor(MONITORING_QUEUE)
export class MonitoringProcessor extends WorkerHost implements OnApplicationBootstrap {
  private readonly logger = new Logger(MonitoringProcessor.name);

  constructor(
    @InjectQueue(MONITORING_QUEUE) private readonly queue: Queue,
    private readonly analytics: ApiAnalyticsService,
  ) {
    super();
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.queue.upsertJobScheduler(
      PURGE_JOB,
      { every: 60 * 60 * 1000 },
      { name: PURGE_JOB, opts: { removeOnComplete: true, removeOnFail: 100 } },
    );
  }

  async process(job: Job): Promise<void> {
    if (job.name === PURGE_JOB) {
      const deleted = await this.analytics.purgeExpired();
      if (deleted > 0) {
        this.logger.log({ deleted }, 'Expired API request logs deleted');
      }
    }
  }
}
