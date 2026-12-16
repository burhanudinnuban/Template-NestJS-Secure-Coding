import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import { Queue } from 'bullmq';
import { NOTIFICATION_QUEUE, type NotificationMessage } from './notification.types.js';

/**
 * Public API of the notification integration. Business modules call `enqueue()`;
 * delivery happens in the background (NotificationProcessor) with automatic retries,
 * so a slow or failing third party never slows down or breaks the HTTP request.
 */
@Injectable()
export class NotificationService {
  constructor(
    @InjectQueue(NOTIFICATION_QUEUE) private readonly queue: Queue<NotificationMessage>,
  ) {}

  async enqueue(message: NotificationMessage): Promise<void> {
    await this.queue.add(
      message.type,
      message,
      // Do not keep secrets (reset links...) in Redis after the job is done.
      message.sensitive ? { removeOnComplete: true, removeOnFail: true } : undefined,
    );
  }
}
