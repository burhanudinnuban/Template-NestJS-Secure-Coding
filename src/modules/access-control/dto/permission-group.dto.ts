import { ApiProperty } from '@nestjs/swagger';

export class PermissionDto {
  @ApiProperty({ example: 'users.read' }) code: string;
  @ApiProperty({ example: 'View users' }) label: string;
}

/** Permissions of one module, with labels translated to the request language. */
export class PermissionGroupDto {
  @ApiProperty({ example: 'users' }) group: string;
  @ApiProperty({ example: 'Users' }) label: string;
  @ApiProperty({ type: [PermissionDto] }) permissions: PermissionDto[];
}
