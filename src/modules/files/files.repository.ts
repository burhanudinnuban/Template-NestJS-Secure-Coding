import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { DeepPartial } from 'typeorm';
import { Repository } from 'typeorm';
import { escapeLikePattern } from '../../common/database/query.utils.js';
import type { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import { StoredFile } from './entities/stored-file.entity.js';

@Injectable()
export class FilesRepository {
  constructor(@InjectRepository(StoredFile) private readonly repository: Repository<StoredFile>) {}

  findById(id: string): Promise<StoredFile | null> {
    return this.repository.findOneBy({ id });
  }

  /** `ownerId = undefined` lists every file (admins only — decided by the service). */
  findPaginated(query: PaginationQueryDto, ownerId?: string): Promise<[StoredFile[], number]> {
    const qb = this.repository
      .createQueryBuilder('file')
      .orderBy('file.createdAt', 'DESC')
      .skip(query.skip)
      .take(query.limit);

    if (ownerId) {
      qb.andWhere('file.ownerId = :ownerId', { ownerId });
    }
    if (query.search) {
      qb.andWhere('file.originalName ILIKE :search', {
        search: `%${escapeLikePattern(query.search)}%`,
      });
    }
    return qb.getManyAndCount();
  }

  save(data: DeepPartial<StoredFile>): Promise<StoredFile> {
    return this.repository.save(this.repository.create(data));
  }

  async softDelete(id: string): Promise<void> {
    await this.repository.softDelete({ id });
  }
}
