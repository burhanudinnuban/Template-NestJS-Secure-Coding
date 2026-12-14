import type { Readable } from 'node:stream';

export interface PutObjectInput {
  /** Object key. ALWAYS generated server-side, never taken from user input. */
  key: string;
  body: Buffer;
  contentType: string;
  metadata?: Record<string, string>;
}

export interface StoredObject {
  stream: Readable;
  contentType?: string;
  contentLength?: number;
}

/** Thrown when the object does not exist (independent of the storage vendor). */
export class StorageObjectNotFoundError extends Error {
  constructor(key: string) {
    super(`Storage object not found: ${key}`);
    this.name = 'StorageObjectNotFoundError';
  }
}

/**
 * Storage "port" (abstraction). Business code depends ONLY on this class, never on a
 * vendor SDK. The current adapter is `S3StorageService` (MinIO / any S3-compatible
 * storage). To switch vendor, write another adapter and change the provider in
 * `StorageModule` — no business code changes needed.
 */
export abstract class StorageService {
  abstract putObject(input: PutObjectInput): Promise<void>;
  abstract getObject(key: string): Promise<StoredObject>;
  abstract deleteObject(key: string): Promise<void>;
  /** Short-lived URL for direct download (bucket stays private). */
  abstract getPresignedDownloadUrl(
    key: string,
    expiresInSeconds: number,
    downloadFileName?: string,
  ): Promise<string>;
  /** Used by the readiness health check. */
  abstract ping(): Promise<void>;
}
