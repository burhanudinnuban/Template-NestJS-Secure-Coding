import { ApiProperty } from '@nestjs/swagger';
import type { StoredFile } from '../entities/stored-file.entity.js';

/** The internal `objectKey` is intentionally NOT exposed. */
export class FileResponseDto {
  @ApiProperty({ format: 'uuid' }) id: string;
  @ApiProperty() originalName: string;
  @ApiProperty() mimeType: string;
  @ApiProperty() sizeBytes: number;
  @ApiProperty() checksumSha256: string;
  @ApiProperty({ format: 'uuid' }) ownerId: string;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt: Date;

  static fromEntity(file: StoredFile): FileResponseDto {
    return {
      id: file.id,
      originalName: file.originalName,
      mimeType: file.mimeType,
      sizeBytes: file.sizeBytes,
      checksumSha256: file.checksumSha256,
      ownerId: file.ownerId,
      createdAt: file.createdAt,
    };
  }
}
