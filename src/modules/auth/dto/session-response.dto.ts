import { ApiProperty } from '@nestjs/swagger';
import type { SessionInfo } from '../services/session.service.js';

export class SessionResponseDto {
  @ApiProperty({ format: 'uuid' }) id: string;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt: string;
  @ApiProperty({ type: String, nullable: true }) ip: string | null;
  @ApiProperty({ type: String, nullable: true }) userAgent: string | null;
  @ApiProperty({ description: 'True for the session making this request' }) current: boolean;

  static from(session: SessionInfo, currentSessionId: string): SessionResponseDto {
    return { ...session, current: session.id === currentSessionId };
  }
}
