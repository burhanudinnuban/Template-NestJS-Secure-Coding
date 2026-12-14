import { ApiProperty } from '@nestjs/swagger';

export class IntegrationStatusDto {
  @ApiProperty({ example: 'sap-erp' }) name: string;
  @ApiProperty({ example: 'erp.example.com' }) host: string;
  @ApiProperty({ enum: ['CLOSED', 'OPEN', 'HALF_OPEN', 'DISABLED'] }) circuit: string;
  @ApiProperty() consecutiveFailures: number;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) lastSuccessAt: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) lastFailureAt: string | null;
  @ApiProperty({ type: String, nullable: true }) lastError: string | null;
}
