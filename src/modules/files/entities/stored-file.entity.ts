import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { SoftDeletableEntity } from '../../../common/entities/base.entity.js';
import { User } from '../../users/entities/user.entity.js';

/** Metadata of a file stored in MinIO. The binary content lives in object storage. */
@Entity({ name: 'files' })
export class StoredFile extends SoftDeletableEntity {
  /** Server-generated key (`uploads/2026/11/<uuid>`). Never derived from user input. */
  @Column({ name: 'object_key', type: 'varchar', length: 512, unique: true })
  objectKey: string;

  /** Sanitized original file name — display only. */
  @Column({ name: 'original_name', type: 'varchar', length: 255 })
  originalName: string;

  @Column({ name: 'mime_type', type: 'varchar', length: 127 })
  mimeType: string;

  @Column({ name: 'size_bytes', type: 'integer' })
  sizeBytes: number;

  /** Integrity check of the stored content. */
  @Column({ name: 'checksum_sha256', type: 'char', length: 64 })
  checksumSha256: string;

  @Index('IDX_files_owner_id')
  @Column({ name: 'owner_id', type: 'uuid' })
  ownerId: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'owner_id' })
  owner?: User;
}
