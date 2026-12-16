import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import { PaginatedResult } from '../../common/dto/paginated-result.js';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface.js';
import type { RequestMeta } from '../../common/interfaces/request-meta.interface.js';
import { sha256 } from '../../common/security/crypto.util.js';
import { sanitizeFileName } from '../../common/security/file-name.util.js';
import { isSignatureMatchingMimeType } from '../../common/security/file-signature.util.js';
import type { AppConfig } from '../../config/configuration.js';
import type { ScanVerdict } from '../../infrastructure/malware-scan/clamav.client.js';
import { MalwareScannerService } from '../../infrastructure/malware-scan/malware-scanner.service.js';
import {
  StorageObjectNotFoundError,
  StorageService,
} from '../../infrastructure/storage/storage.service.js';
import { AuditAction } from '../audit/audit-action.enum.js';
import { AuditService } from '../audit/audit.service.js';
import type { StoredFile } from './entities/stored-file.entity.js';
import { FilePermissions } from './files.permissions.js';
import { FileErrors } from './files.errors.js';
import { FilesRepository } from './files.repository.js';
import type { UploadedFileInput } from './interfaces/uploaded-file.interface.js';

@Injectable()
export class FilesService {
  private readonly logger = new Logger(FilesService.name);
  private readonly uploadConfig: AppConfig['upload'];

  constructor(
    private readonly files: FilesRepository,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    private readonly scanner: MalwareScannerService,
    config: ConfigService<AppConfig, true>,
  ) {
    this.uploadConfig = config.get('upload', { infer: true });
  }

  /**
   * Secure upload pipeline:
   *  1. size limit           (also enforced earlier by Multer)
   *  2. MIME allow-list      (configurable via UPLOAD_ALLOWED_MIME_TYPES)
   *  3. magic-number check   (the content must really be what the client claims)
   *  4. antivirus scan       (ClamAV, fail closed — see MALWARE_SCAN_ENABLED)
   *  5. server-generated key (no path traversal, no overwriting other files)
   */
  async upload(
    file: UploadedFileInput | undefined,
    actor: AuthenticatedUser,
    meta: RequestMeta,
  ): Promise<StoredFile> {
    if (!file || file.size === 0) {
      throw FileErrors.required();
    }
    this.assertFileIsAllowed(file);
    await this.assertNoMalware(file, actor, meta);

    const now = new Date();
    const month = String(now.getUTCMonth() + 1).padStart(2, '0');
    const objectKey = `uploads/${now.getUTCFullYear()}/${month}/${randomUUID()}`;

    await this.storage.putObject({
      key: objectKey,
      body: file.buffer,
      contentType: file.mimetype,
      metadata: { 'uploaded-by': actor.id },
    });

    let saved: StoredFile;
    try {
      saved = await this.files.save({
        objectKey,
        originalName: sanitizeFileName(file.originalname),
        mimeType: file.mimetype,
        sizeBytes: file.size,
        checksumSha256: sha256(file.buffer),
        ownerId: actor.id,
      });
    } catch (error) {
      // Keep storage and database consistent: remove the orphan object.
      await this.storage
        .deleteObject(objectKey)
        .catch((cleanupError: unknown) =>
          this.logger.error({ err: cleanupError, objectKey }, 'Failed to clean up orphan object'),
        );
      throw error;
    }

    await this.audit.record({
      action: AuditAction.FILE_UPLOADED,
      actorId: actor.id,
      target: { type: 'file', id: saved.id },
      meta,
      metadata: { mimeType: saved.mimeType, sizeBytes: saved.sizeBytes },
    });
    return saved;
  }

  async list(
    query: PaginationQueryDto,
    actor: AuthenticatedUser,
  ): Promise<PaginatedResult<StoredFile>> {
    // Users only see their own files, unless they may manage every user's files.
    const ownerFilter = canManageAllFiles(actor) ? undefined : actor.id;
    const [items, total] = await this.files.findPaginated(query, ownerFilter);
    return PaginatedResult.of(items, total, query.page, query.limit);
  }

  async getById(id: string, actor: AuthenticatedUser): Promise<StoredFile> {
    return this.findAccessibleFile(id, actor);
  }

  async download(
    id: string,
    actor: AuthenticatedUser,
    meta: RequestMeta,
  ): Promise<{ file: StoredFile; stream: Readable }> {
    const file = await this.findAccessibleFile(id, actor);
    try {
      const object = await this.storage.getObject(file.objectKey);
      await this.audit.record({
        action: AuditAction.FILE_DOWNLOADED,
        actorId: actor.id,
        target: { type: 'file', id: file.id },
        meta,
      });
      return { file, stream: object.stream };
    } catch (error) {
      if (error instanceof StorageObjectNotFoundError) {
        this.logger.error({ fileId: file.id }, 'File metadata exists but object is missing');
        throw FileErrors.notFound();
      }
      throw error;
    }
  }

  async remove(id: string, actor: AuthenticatedUser, meta: RequestMeta): Promise<void> {
    const file = await this.findAccessibleFile(id, actor);
    await this.files.softDelete(file.id);
    await this.storage.deleteObject(file.objectKey);
    await this.audit.record({
      action: AuditAction.FILE_DELETED,
      actorId: actor.id,
      target: { type: 'file', id: file.id },
      meta,
    });
  }

  /**
   * Antivirus scan before anything is stored. No verdict (scanner down, timeout, file above
   * clamd's StreamMaxLength) means no upload: fail closed.
   */
  private async assertNoMalware(
    file: UploadedFileInput,
    actor: AuthenticatedUser,
    meta: RequestMeta,
  ): Promise<void> {
    if (!this.scanner.enabled) {
      return;
    }
    let verdict: ScanVerdict;
    try {
      verdict = await this.scanner.scan(file.buffer);
    } catch (error) {
      this.logger.error({ err: error }, 'Malware scan failed: upload rejected (fail closed)');
      throw FileErrors.scanUnavailable();
    }
    if (verdict.clean) {
      return;
    }
    // The signature name goes to the audit trail (and the security alerts), not to the client.
    await this.audit.record({
      action: AuditAction.FILE_MALWARE_DETECTED,
      actorId: actor.id,
      meta,
      metadata: {
        signature: verdict.signature,
        originalName: sanitizeFileName(file.originalname),
        mimeType: file.mimetype,
        sizeBytes: file.size,
        checksumSha256: sha256(file.buffer),
      },
    });
    throw FileErrors.malwareDetected();
  }

  /**
   * Object-level authorization (prevents IDOR): a user may only access their own
   * files. Unauthorized access returns 404, not 403, so file ids cannot be probed.
   */
  private async findAccessibleFile(id: string, actor: AuthenticatedUser): Promise<StoredFile> {
    const file = await this.files.findById(id);
    if (!file || (file.ownerId !== actor.id && !canManageAllFiles(actor))) {
      throw FileErrors.notFound();
    }
    return file;
  }

  private assertFileIsAllowed(file: UploadedFileInput): void {
    const { maxFileSizeBytes, allowedMimeTypes } = this.uploadConfig;
    if (file.size > maxFileSizeBytes) {
      throw FileErrors.tooLarge(Math.round(maxFileSizeBytes / 1024 / 1024));
    }
    if (!allowedMimeTypes.includes(file.mimetype)) {
      throw FileErrors.typeNotAllowed(allowedMimeTypes);
    }
    if (!isSignatureMatchingMimeType(file.buffer, file.mimetype)) {
      throw FileErrors.contentMismatch();
    }
  }
}

function canManageAllFiles(actor: AuthenticatedUser): boolean {
  return actor.permissions.includes(FilePermissions.MANAGE_ALL);
}
