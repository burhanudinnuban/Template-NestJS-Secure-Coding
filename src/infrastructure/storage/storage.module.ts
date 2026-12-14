import { Global, Module } from '@nestjs/common';
import { S3StorageService } from './s3-storage.service.js';
import { StorageService } from './storage.service.js';

/**
 * Binds the storage port to the MinIO/S3 adapter.
 * Inject `StorageService` (the abstraction) in your code, never `S3StorageService`.
 */
@Global()
@Module({
  providers: [{ provide: StorageService, useClass: S3StorageService }],
  exports: [StorageService],
})
export class StorageModule {}
