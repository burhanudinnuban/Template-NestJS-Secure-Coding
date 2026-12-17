import { Readable } from 'node:stream';
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  NoSuchKey,
  NotFound,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../../config/configuration.js';
import { buildContentDisposition } from '../../common/security/file-name.util.js';
import {
  type PutObjectInput,
  StorageObjectNotFoundError,
  StorageService,
  type StoredObject,
} from './storage.service.js';

const MAX_PRESIGNED_URL_TTL_SECONDS = 3600;

/**
 * Storage adapter for MinIO (or any S3-compatible storage: Ceph, AWS S3, ...),
 * using the official AWS SDK v3.
 *
 * Security defaults:
 *  - The bucket is private; objects are only reachable through the API or a
 *    short-lived presigned URL.
 *  - Credentials come from environment variables / secret manager, never from code.
 */
@Injectable()
export class S3StorageService extends StorageService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(S3StorageService.name);
  private readonly client: S3Client;
  private readonly bucket: string;
  private readonly autoCreateBucket: boolean;
  /** Endpoint without credentials or path — safe to put in log and error messages. */
  private readonly endpointOrigin: string;

  constructor(config: ConfigService<AppConfig, true>) {
    super();
    const storage = config.get('storage', { infer: true });
    this.bucket = storage.bucket;
    this.autoCreateBucket = storage.autoCreateBucket;
    this.endpointOrigin = new URL(storage.endpoint).origin;
    this.client = new S3Client({
      endpoint: storage.endpoint,
      region: storage.region,
      forcePathStyle: storage.forcePathStyle,
      credentials: { accessKeyId: storage.accessKey, secretAccessKey: storage.secretKey },
      // Maximum compatibility with MinIO and other S3-compatible servers.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
  }

  async onModuleInit(): Promise<void> {
    if (this.autoCreateBucket) {
      await this.ensureBucketExists();
    }
  }

  onModuleDestroy(): void {
    this.client.destroy();
  }

  async putObject(input: PutObjectInput): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: input.key,
        Body: input.body,
        ContentType: input.contentType,
        ContentLength: input.body.length,
        Metadata: input.metadata,
      }),
    );
  }

  async getObject(key: string): Promise<StoredObject> {
    try {
      const result = await this.client.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      );
      if (!(result.Body instanceof Readable)) {
        throw new StorageObjectNotFoundError(key);
      }
      return {
        stream: result.Body,
        contentType: result.ContentType,
        contentLength: result.ContentLength,
      };
    } catch (error) {
      if (error instanceof NoSuchKey || error instanceof NotFound) {
        throw new StorageObjectNotFoundError(key);
      }
      throw error;
    }
  }

  async deleteObject(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  async getPresignedDownloadUrl(
    key: string,
    expiresInSeconds: number,
    downloadFileName?: string,
  ): Promise<string> {
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ResponseContentDisposition: downloadFileName
        ? buildContentDisposition(downloadFileName)
        : undefined,
    });
    return getSignedUrl(this.client, command, {
      expiresIn: Math.min(expiresInSeconds, MAX_PRESIGNED_URL_TTL_SECONDS),
    });
  }

  async ping(): Promise<void> {
    await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
  }

  private async ensureBucketExists(): Promise<void> {
    try {
      await this.ping();
    } catch (error) {
      const isMissing =
        error instanceof NotFound ||
        (error instanceof S3ServiceException && error.$metadata.httpStatusCode === 404);
      if (!isMissing) {
        throw new Error(this.describeStartupFailure(error), { cause: error });
      }
      await this.client.send(new CreateBucketCommand({ Bucket: this.bucket }));
      this.logger.log(`Created storage bucket "${this.bucket}"`);
    }
  }

  /**
   * Turns an opaque SDK error (a HEAD request has no body, so S3 reports e.g. "UnknownError")
   * into an actionable startup message. Never includes the credentials.
   */
  private describeStartupFailure(error: unknown): string {
    const where = `Object storage at ${this.endpointOrigin} (bucket "${this.bucket}")`;
    const status = error instanceof S3ServiceException ? error.$metadata.httpStatusCode : undefined;
    if (status === 401 || status === 403) {
      return (
        `${where} rejected the credentials (HTTP ${status}). Check STORAGE_ACCESS_KEY / ` +
        "STORAGE_SECRET_KEY, and that STORAGE_ENDPOINT points at THIS project's storage — " +
        'another MinIO may be using the port (docker ps).'
      );
    }
    if (status !== undefined) {
      return `${where} answered HTTP ${status} to the bucket check.`;
    }
    const reason = error instanceof Error ? error.message : String(error);
    return (
      `${where} is not reachable (${reason}). Start it (docker compose up -d minio) ` +
      'or fix STORAGE_ENDPOINT.'
    );
  }
}
