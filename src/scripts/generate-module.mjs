#!/usr/bin/env node
/**
 * Scaffolds a new CRUD feature module that follows the project standard
 * (controller -> service -> repository, DTOs, errors, permissions, i18n, audit, unit test).
 *
 *   npm run generate:module -- project
 *   npm run generate:module -- category --plural categories
 *
 * Afterwards:
 *   1. Adjust the entity / DTOs to your domain.
 *   2. npm run migration:generate -- Create<Name>Table   (then review the SQL)
 *   3. npm run migration:run
 *   4. Give the new permissions to roles (Roles page) and add a menu (Menus page).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..', '..');
const SRC = join(ROOT, 'src');

// ---------- Input & naming ----------
const args = process.argv.slice(2);
const singular = args[0];
if (!singular || !/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(singular)) {
  console.error('Usage: npm run generate:module -- <singular-kebab-case-name> [--plural <plural>]');
  console.error('Example: npm run generate:module -- work-order');
  process.exit(1);
}
const pluralIndex = args.indexOf('--plural');
const plural = pluralIndex >= 0 ? args[pluralIndex + 1] : pluralize(singular);
if (!plural || !/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(plural)) {
  console.error('Invalid --plural value');
  process.exit(1);
}

const n = {
  kebab: singular, // work-order
  kebabPlural: plural, // work-orders
  pascal: toPascal(singular), // WorkOrder
  pascalPlural: toPascal(plural), // WorkOrders
  camel: toCamel(singular), // workOrder
  camelPlural: toCamel(plural), // workOrders
  table: plural.replaceAll('-', '_'), // work_orders
  constant: singular.replaceAll('-', '_').toUpperCase(), // WORK_ORDER
  dotted: singular, // work-order (audit action prefix)
  title: toTitle(plural), // Work Orders
};

const moduleDir = join(SRC, 'modules', n.kebabPlural);
if (existsSync(moduleDir)) {
  console.error(`Module already exists: ${relative(ROOT, moduleDir)}`);
  process.exit(1);
}

// ---------- Files ----------
const files = {
  [`${n.kebabPlural}.permissions.ts`]: `/**
 * Permissions of the ${n.kebabPlural} module (registered in
 * src/modules/access-control/permission-catalog.ts). Assign them to roles in the Roles page.
 */
export const ${n.pascal}Permissions = {
  READ: '${n.kebabPlural}.read',
  CREATE: '${n.kebabPlural}.create',
  UPDATE: '${n.kebabPlural}.update',
  DELETE: '${n.kebabPlural}.delete',
} as const;
`,

  [`${n.kebabPlural}.module.ts`]: `import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ${n.pascal} } from './entities/${n.kebab}.entity.js';
import { ${n.pascalPlural}Controller } from './${n.kebabPlural}.controller.js';
import { ${n.pascalPlural}Repository } from './${n.kebabPlural}.repository.js';
import { ${n.pascalPlural}Service } from './${n.kebabPlural}.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([${n.pascal}])],
  controllers: [${n.pascalPlural}Controller],
  providers: [${n.pascalPlural}Service, ${n.pascalPlural}Repository],
  exports: [${n.pascalPlural}Service],
})
export class ${n.pascalPlural}Module {}
`,

  [`entities/${n.kebab}.entity.ts`]: `import { Column, Entity, Index } from 'typeorm';
import { SoftDeletableEntity } from '../../../common/entities/base.entity.js';

@Entity({ name: '${n.table}' })
export class ${n.pascal} extends SoftDeletableEntity {
  @Column({ type: 'varchar', length: 150 })
  name: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Index('IDX_${n.table}_created_by')
  @Column({ name: 'created_by', type: 'uuid' })
  createdBy: string;
}
`,

  [`dto/create-${n.kebab}.dto.ts`]: `import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { trim } from '../../../common/validation/transformers.js';
import { msg } from '../../../common/validation/validation-message.js';

export class Create${n.pascal}Dto {
  @ApiProperty({ maxLength: 150 })
  @Transform(trim)
  @IsString(msg('isString'))
  @IsNotEmpty(msg('isNotEmpty'))
  @MaxLength(150, msg('maxLength'))
  name: string;

  @ApiPropertyOptional({ maxLength: 2000 })
  @IsOptional()
  @Transform(trim)
  @IsString(msg('isString'))
  @MaxLength(2000, msg('maxLength'))
  description?: string;
}
`,

  [`dto/update-${n.kebab}.dto.ts`]: `import { PartialType } from '@nestjs/swagger';
import { Create${n.pascal}Dto } from './create-${n.kebab}.dto.js';

export class Update${n.pascal}Dto extends PartialType(Create${n.pascal}Dto) {}
`,

  [`dto/query-${n.kebabPlural}.dto.ts`]: `import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto.js';

/** Add module-specific filters here (validate every one of them). */
export class Query${n.pascalPlural}Dto extends PaginationQueryDto {}
`,

  [`dto/${n.kebab}-response.dto.ts`]: `import { ApiProperty } from '@nestjs/swagger';
import type { ${n.pascal} } from '../entities/${n.kebab}.entity.js';

/** Map fields explicitly — never return the entity itself. */
export class ${n.pascal}ResponseDto {
  @ApiProperty({ format: 'uuid' }) id: string;
  @ApiProperty() name: string;
  @ApiProperty({ type: String, nullable: true }) description: string | null;
  @ApiProperty({ format: 'uuid' }) createdBy: string;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt: Date;
  @ApiProperty({ type: String, format: 'date-time' }) updatedAt: Date;

  static fromEntity(entity: ${n.pascal}): ${n.pascal}ResponseDto {
    return {
      id: entity.id,
      name: entity.name,
      description: entity.description,
      createdBy: entity.createdBy,
      createdAt: entity.createdAt,
      updatedAt: entity.updatedAt,
    };
  }
}
`,

  [`${n.kebabPlural}.errors.ts`]: `import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';

export const ${n.pascal}Errors = {
  notFound: () =>
    new AppException({
      code: '${n.constant}_NOT_FOUND',
      status: HttpStatus.NOT_FOUND,
      messageKey: '${n.kebabPlural}.errors.notFound',
    }),
};
`,

  [`${n.kebabPlural}.repository.ts`]: `import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { DeepPartial } from 'typeorm';
import { Repository } from 'typeorm';
import { escapeLikePattern } from '../../common/database/query.utils.js';
import type { Query${n.pascalPlural}Dto } from './dto/query-${n.kebabPlural}.dto.js';
import { ${n.pascal} } from './entities/${n.kebab}.entity.js';

/** All database access of the module. Always bind values as parameters (:name). */
@Injectable()
export class ${n.pascalPlural}Repository {
  constructor(@InjectRepository(${n.pascal}) private readonly repository: Repository<${n.pascal}>) {}

  findById(id: string): Promise<${n.pascal} | null> {
    return this.repository.findOneBy({ id });
  }

  findPaginated(query: Query${n.pascalPlural}Dto): Promise<[${n.pascal}[], number]> {
    const qb = this.repository
      .createQueryBuilder('${n.camel}')
      .orderBy('${n.camel}.createdAt', 'DESC')
      .skip(query.skip)
      .take(query.limit);

    if (query.search) {
      qb.andWhere('${n.camel}.name ILIKE :search', {
        search: \`%\${escapeLikePattern(query.search)}%\`,
      });
    }
    return qb.getManyAndCount();
  }

  create(data: DeepPartial<${n.pascal}>): ${n.pascal} {
    return this.repository.create(data);
  }

  save(entity: ${n.pascal}): Promise<${n.pascal}> {
    return this.repository.save(entity);
  }

  async softDelete(id: string): Promise<void> {
    await this.repository.softDelete({ id });
  }
}
`,

  [`${n.kebabPlural}.service.ts`]: `import { Injectable } from '@nestjs/common';
import { PaginatedResult } from '../../common/dto/paginated-result.js';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface.js';
import type { RequestMeta } from '../../common/interfaces/request-meta.interface.js';
import { AuditAction } from '../audit/audit-action.enum.js';
import { AuditService } from '../audit/audit.service.js';
import type { Create${n.pascal}Dto } from './dto/create-${n.kebab}.dto.js';
import type { Query${n.pascalPlural}Dto } from './dto/query-${n.kebabPlural}.dto.js';
import type { Update${n.pascal}Dto } from './dto/update-${n.kebab}.dto.js';
import type { ${n.pascal} } from './entities/${n.kebab}.entity.js';
import { ${n.pascal}Errors } from './${n.kebabPlural}.errors.js';
import { ${n.pascalPlural}Repository } from './${n.kebabPlural}.repository.js';

/** Business rules of the ${n.kebabPlural} module. No HTTP and no SQL here. */
@Injectable()
export class ${n.pascalPlural}Service {
  constructor(
    private readonly repository: ${n.pascalPlural}Repository,
    private readonly audit: AuditService,
  ) {}

  async list(query: Query${n.pascalPlural}Dto): Promise<PaginatedResult<${n.pascal}>> {
    const [items, total] = await this.repository.findPaginated(query);
    return PaginatedResult.of(items, total, query.page, query.limit);
  }

  async getById(id: string): Promise<${n.pascal}> {
    const entity = await this.repository.findById(id);
    if (!entity) {
      throw ${n.pascal}Errors.notFound();
    }
    return entity;
  }

  async create(
    dto: Create${n.pascal}Dto,
    actor: AuthenticatedUser,
    meta: RequestMeta,
  ): Promise<${n.pascal}> {
    const entity = await this.repository.save(
      this.repository.create({
        name: dto.name,
        description: dto.description ?? null,
        createdBy: actor.id,
      }),
    );
    await this.audit.record({
      action: AuditAction.${n.constant}_CREATED,
      actorId: actor.id,
      target: { type: '${n.kebab}', id: entity.id },
      meta,
    });
    return entity;
  }

  async update(
    id: string,
    dto: Update${n.pascal}Dto,
    actor: AuthenticatedUser,
    meta: RequestMeta,
  ): Promise<${n.pascal}> {
    const entity = await this.getById(id);
    // Explicit assignment (no Object.assign(entity, dto)) = no mass assignment.
    if (dto.name !== undefined) {
      entity.name = dto.name;
    }
    if (dto.description !== undefined) {
      entity.description = dto.description;
    }
    const saved = await this.repository.save(entity);
    await this.audit.record({
      action: AuditAction.${n.constant}_UPDATED,
      actorId: actor.id,
      target: { type: '${n.kebab}', id },
      meta,
      metadata: { changedFields: Object.keys(dto) },
    });
    return saved;
  }

  async remove(id: string, actor: AuthenticatedUser, meta: RequestMeta): Promise<void> {
    await this.getById(id);
    await this.repository.softDelete(id);
    await this.audit.record({
      action: AuditAction.${n.constant}_DELETED,
      actorId: actor.id,
      target: { type: '${n.kebab}', id },
      meta,
    });
  }
}
`,

  [`${n.kebabPlural}.controller.ts`]: `import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiNoContentResponse, ApiTags } from '@nestjs/swagger';
import { CurrentUser, ReqMeta } from '../../common/decorators/index.js';
import type { PaginatedResult } from '../../common/dto/paginated-result.js';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface.js';
import type { RequestMeta } from '../../common/interfaces/request-meta.interface.js';
import {
  ApiDataResponse,
  ApiPaginatedResponse,
} from '../../common/swagger/api-response.decorators.js';
import { Create${n.pascal}Dto } from './dto/create-${n.kebab}.dto.js';
import { ${n.pascal}ResponseDto } from './dto/${n.kebab}-response.dto.js';
import { Query${n.pascalPlural}Dto } from './dto/query-${n.kebabPlural}.dto.js';
import { Update${n.pascal}Dto } from './dto/update-${n.kebab}.dto.js';
import { RequirePermissions } from '../access-control/decorators/access-policy.decorator.js';
import { ${n.pascal}Permissions } from './${n.kebabPlural}.permissions.js';
import { ${n.pascalPlural}Service } from './${n.kebabPlural}.service.js';

/**
 * Every route declares the permission it needs (deny by default).
 * Administrators decide which roles get these permissions in the Roles page.
 */
@ApiTags('${n.title}')
@ApiCookieAuth()
@ApiBearerAuth()
@Controller({ path: '${n.kebabPlural}', version: '1' })
export class ${n.pascalPlural}Controller {
  constructor(private readonly ${n.camelPlural}Service: ${n.pascalPlural}Service) {}

  @Get()
  @RequirePermissions(${n.pascal}Permissions.READ)
  @ApiPaginatedResponse(${n.pascal}ResponseDto)
  async list(@Query() query: Query${n.pascalPlural}Dto): Promise<PaginatedResult<${n.pascal}ResponseDto>> {
    const result = await this.${n.camelPlural}Service.list(query);
    return result.map((entity) => ${n.pascal}ResponseDto.fromEntity(entity));
  }

  @Get(':id')
  @RequirePermissions(${n.pascal}Permissions.READ)
  @ApiDataResponse(${n.pascal}ResponseDto)
  async getById(@Param('id', ParseUUIDPipe) id: string): Promise<${n.pascal}ResponseDto> {
    return ${n.pascal}ResponseDto.fromEntity(await this.${n.camelPlural}Service.getById(id));
  }

  @Post()
  @RequirePermissions(${n.pascal}Permissions.CREATE)
  @ApiDataResponse(${n.pascal}ResponseDto, { status: HttpStatus.CREATED })
  async create(
    @Body() dto: Create${n.pascal}Dto,
    @CurrentUser() actor: AuthenticatedUser,
    @ReqMeta() meta: RequestMeta,
  ): Promise<${n.pascal}ResponseDto> {
    return ${n.pascal}ResponseDto.fromEntity(await this.${n.camelPlural}Service.create(dto, actor, meta));
  }

  @Patch(':id')
  @RequirePermissions(${n.pascal}Permissions.UPDATE)
  @ApiDataResponse(${n.pascal}ResponseDto)
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: Update${n.pascal}Dto,
    @CurrentUser() actor: AuthenticatedUser,
    @ReqMeta() meta: RequestMeta,
  ): Promise<${n.pascal}ResponseDto> {
    return ${n.pascal}ResponseDto.fromEntity(
      await this.${n.camelPlural}Service.update(id, dto, actor, meta),
    );
  }

  @Delete(':id')
  @RequirePermissions(${n.pascal}Permissions.DELETE)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthenticatedUser,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    await this.${n.camelPlural}Service.remove(id, actor, meta);
  }
}
`,

  [`${n.kebabPlural}.service.spec.ts`]: `import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface.js';
import type { RequestMeta } from '../../common/interfaces/request-meta.interface.js';
import type { AuditService } from '../audit/audit.service.js';
import type { ${n.pascal} } from './entities/${n.kebab}.entity.js';
import type { ${n.pascalPlural}Repository } from './${n.kebabPlural}.repository.js';
import { ${n.pascal}Permissions } from './${n.kebabPlural}.permissions.js';
import { ${n.pascalPlural}Service } from './${n.kebabPlural}.service.js';

const actor: AuthenticatedUser = {
  id: 'user-1',
  sessionId: 's1',
  roles: ['admin'],
  permissions: Object.values(${n.pascal}Permissions),
};
const meta: RequestMeta = { ip: null, userAgent: null, requestId: null };

function setup() {
  const repository = {
    findById: vi.fn(),
    findPaginated: vi.fn(),
    create: vi.fn((data: Partial<${n.pascal}>) => data),
    save: vi.fn((entity: Partial<${n.pascal}>) => Promise.resolve({ id: 'id-1', ...entity })),
    softDelete: vi.fn(),
  };
  const audit = { record: vi.fn() };
  const service = new ${n.pascalPlural}Service(
    repository as unknown as ${n.pascalPlural}Repository,
    audit as unknown as AuditService,
  );
  return { service, repository, audit };
}

describe('${n.pascalPlural}Service', () => {
  it('creates an entity owned by the actor and writes an audit log', async () => {
    const { service, audit } = setup();

    const result = await service.create({ name: 'Example' }, actor, meta);

    expect(result).toMatchObject({ name: 'Example', createdBy: actor.id });
    expect(audit.record).toHaveBeenCalledTimes(1);
  });

  it('throws NOT_FOUND for an unknown id', async () => {
    const { service, repository } = setup();
    repository.findById.mockResolvedValue(null);

    await expect(service.getById('missing')).rejects.toMatchObject({
      code: '${n.constant}_NOT_FOUND',
    });
  });
});
`,
};

for (const [file, content] of Object.entries(files)) {
  const target = join(moduleDir, file);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
}

// ---------- i18n ----------
const i18nMessages = {
  id: { errors: { notFound: 'Data tidak ditemukan.' } },
  en: { errors: { notFound: 'Data not found.' } },
};
for (const [lang, messages] of Object.entries(i18nMessages)) {
  writeFileSync(
    join(SRC, 'i18n', lang, `${n.kebabPlural}.json`),
    `${JSON.stringify(messages, null, 2)}\n`,
  );
}

// ---------- Registration ----------
insertAtMarker(
  join(SRC, 'modules', 'index.ts'),
  '// <generator:imports>',
  `import { ${n.pascalPlural}Module } from './${n.kebabPlural}/${n.kebabPlural}.module.js';`,
);
insertAtMarker(
  join(SRC, 'modules', 'index.ts'),
  '  // <generator:modules>',
  `  ${n.pascalPlural}Module,`,
);
insertAtMarker(
  join(SRC, 'modules', 'audit', 'audit-action.enum.ts'),
  '  // <generator:audit-actions>',
  [
    `  ${n.constant}_CREATED = '${n.dotted}.created',`,
    `  ${n.constant}_UPDATED = '${n.dotted}.updated',`,
    `  ${n.constant}_DELETED = '${n.dotted}.deleted',`,
  ].join('\n'),
);

// Permission catalog + labels (translate them in src/i18n/<lang>/permissions.json).
const catalog = join(SRC, 'modules', 'access-control', 'permission-catalog.ts');
insertAtMarker(
  catalog,
  '// <generator:permission-imports>',
  `import { ${n.pascal}Permissions } from '../${n.kebabPlural}/${n.kebabPlural}.permissions.js';`,
);
insertAtMarker(
  catalog,
  '  // <generator:permission-groups>',
  `  ${/^[a-z][a-z0-9]*$/.test(n.kebabPlural) ? n.kebabPlural : `'${n.kebabPlural}'`}: ${n.pascal}Permissions,`,
);
const permissionLabels = {
  id: { read: `Melihat ${n.title}`, create: `Menambah ${n.title}`, update: `Mengubah ${n.title}`, delete: `Menghapus ${n.title}` },
  en: { read: `View ${n.title}`, create: `Create ${n.title}`, update: `Edit ${n.title}`, delete: `Delete ${n.title}` },
};
for (const [lang, actions] of Object.entries(permissionLabels)) {
  const file = join(SRC, 'i18n', lang, 'permissions.json');
  const labels = JSON.parse(readFileSync(file, 'utf8'));
  labels[n.kebabPlural] = { label: n.title, actions };
  writeFileSync(file, `${JSON.stringify(labels, null, 2)}\n`);
}

// Format the generated code with the project's Prettier config.
spawnSync(
  process.execPath,
  [
    join(ROOT, 'node_modules', 'prettier', 'bin', 'prettier.cjs'),
    '--write',
    moduleDir,
    catalog,
    '--log-level',
    'warn',
  ],
  { cwd: ROOT, stdio: 'inherit' },
);

console.log(`\nModule "${n.kebabPlural}" created in ${relative(ROOT, moduleDir)}`);
console.log('\nNext steps:');
console.log(`  1. Adjust the entity and DTOs in src/modules/${n.kebabPlural}/`);
console.log(`  2. npm run migration:generate -- Create${n.pascalPlural}Table   (review the SQL!)`);
console.log('  3. npm run migration:run');
console.log(`  4. Translate messages in src/i18n/{id,en}/${n.kebabPlural}.json and permissions.json`);
console.log(`  5. Roles page: give ${n.kebabPlural}.* permissions to the roles that need them`);
console.log(`  6. Menus page: add a menu (path /${n.kebabPlural}, permission ${n.kebabPlural}.read)`);

// ---------- Helpers ----------
function insertAtMarker(file, marker, text) {
  const source = readFileSync(file, 'utf8');
  if (!source.includes(marker)) {
    console.error(`Marker "${marker.trim()}" not found in ${relative(ROOT, file)} — register manually.`);
    return;
  }
  writeFileSync(file, source.replace(marker, `${text}\n${marker}`));
}

function pluralize(word) {
  if (/[^aeiou]y$/.test(word)) {
    return `${word.slice(0, -1)}ies`;
  }
  if (/(s|x|z|ch|sh)$/.test(word)) {
    return `${word}es`;
  }
  return `${word}s`;
}

function toPascal(kebab) {
  return kebab
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
}

function toCamel(kebab) {
  const pascal = toPascal(kebab);
  return pascal.charAt(0).toLowerCase() + pascal.slice(1);
}

function toTitle(kebab) {
  return kebab
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}
