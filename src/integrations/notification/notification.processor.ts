import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { NotificationChannel } from './notification-channel.js';
import { NOTIFICATION_QUEUE, type NotificationMessage } from './notification.types.js';

/** Background worker: delivers queued notifications through the configured channel. */
@Processor(NOTIFICATION_QUEUE, { concurrency: 5 })
export class NotificationProcessor extends WorkerHost {
  private readonly logger = new Logger(NotificationProcessor.name);

  constructor(private readonly channel: NotificationChannel) {
    super();
  }

  async process(job: Job<NotificationMessage>): Promise<void> {
    try {
      // The job id is stable across retries -> the receiver can de-duplicate.
      await this.channel.send(job.data, { eventId: `${NOTIFICATION_QUEUE}-${job.id}` });
    } catch (error) {
      this.logger.warn(
        { err: error, jobId: job.id, attempt: job.attemptsMade + 1 },
        `Notification delivery via "${this.channel.name}" failed`,
      );
      throw error; // BullMQ retries according to the job options
    }
  }
}
