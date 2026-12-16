import { applyDecorators, type Type } from '@nestjs/common';
import { ApiExtraModels, ApiProperty, ApiResponse, getSchemaPath } from '@nestjs/swagger';

export class PaginationMetaDto {
  @ApiProperty({ example: 1 }) page: number;
  @ApiProperty({ example: 20 }) limit: number;
  @ApiProperty({ example: 42 }) total: number;
  @ApiProperty({ example: 3 }) totalPages: number;
}

/**
 * Documents a response wrapped in the standard envelope `{ success, data, requestId }`.
 *
 * @example
 *   @ApiDataResponse(UserResponseDto)
 *   @ApiDataResponse(UserResponseDto, { status: 201 })
 *   @ApiDataResponse(RoleResponseDto, { isArray: true })
 */
export const ApiDataResponse = <TModel extends Type<unknown>>(
  model: TModel,
  options: { status?: number; description?: string; isArray?: boolean } = {},
) =>
  applyDecorators(
    ApiExtraModels(model),
    ApiResponse({
      status: options.status ?? 200,
      description: options.description,
      schema: {
        properties: {
          success: { type: 'boolean', example: true },
          data: options.isArray
            ? { type: 'array', items: { $ref: getSchemaPath(model) } }
            : { $ref: getSchemaPath(model) },
          requestId: { type: 'string', nullable: true },
        },
      },
    }),
  );

/** Documents a paginated list response `{ success, data: [], meta, requestId }`. */
export const ApiPaginatedResponse = <TModel extends Type<unknown>>(model: TModel) =>
  applyDecorators(
    ApiExtraModels(model, PaginationMetaDto),
    ApiResponse({
      status: 200,
      schema: {
        properties: {
          success: { type: 'boolean', example: true },
          data: { type: 'array', items: { $ref: getSchemaPath(model) } },
          meta: { $ref: getSchemaPath(PaginationMetaDto) },
          requestId: { type: 'string', nullable: true },
        },
      },
    }),
  );
