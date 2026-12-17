import { ApiProperty } from '@nestjs/swagger';

export class PermissionDto {
  @ApiProperty({ example: 'users.read' }) code: string;
  @ApiProperty({ example: 'View users' }) label: string;
  @ApiProperty({
    description: 'Only the superadmin role has it: it cannot be given to any other role',
  })
  superadminOnly: boolean;
}

/** Permissions of one module, with labels translated to the request language. */
export class PermissionGroupDto {
  @ApiProperty({ example: 'users' }) group: string;
  @ApiProperty({ example: 'Users' }) label: string;
  @ApiProperty({ type: [PermissionDto] }) permissions: PermissionDto[];
}
