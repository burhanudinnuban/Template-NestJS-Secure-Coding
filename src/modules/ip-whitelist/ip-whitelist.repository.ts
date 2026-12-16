import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type DeepPartial, Repository } from 'typeorm';
import { escapeLikePattern } from '../../common/database/query.utils.js';
import type { QueryIpWhitelistDto } from './dto/query-ip-whitelist.dto.js';
import { IpWhitelistEntry } from './entities/ip-whitelist-entry.entity.js';

@Injectable()
export class IpWhitelistRepository {
  constructor(
    @InjectRepository(IpWhitelistEntry) private readonly repository: Repository<IpWhitelistEntry>,
  ) {}

  findPaginated(query: QueryIpWhitelistDto): Promise<[IpWhitelistEntry[], number]> {
    const qb = this.repository
      .createQueryBuilder('entry')
      .orderBy('entry.createdAt', 'DESC')
      .addOrderBy('entry.id', 'ASC')
      .skip(query.skip)
      .take(query.limit);

    if (query.search) {
      qb.andWhere('(entry.label ILIKE :search OR CAST(entry.cidr AS text) ILIKE :search)', {
        search: `%${escapeLikePattern(query.search)}%`,
      });
    }
    if (query.isActive !== undefined) {
      qb.andWhere('entry.isActive = :isActive', { isActive: query.isActive });
    }
    return qb.getManyAndCount();
  }

  /** Entries that can currently match (active, not expired) — loaded into the IP filter. */
  findEffective(): Promise<Pick<IpWhitelistEntry, 'id' | 'cidr' | 'expiresAt'>[]> {
    return this.repository
      .createQueryBuilder('entry')
      .select(['entry.id', 'entry.cidr', 'entry.expiresAt'])
      .where('entry.isActive = true')
      .andWhere('(entry.expiresAt IS NULL OR entry.expiresAt > now())')
      .getMany();
  }

  findById(id: string): Promise<IpWhitelistEntry | null> {
    return this.repository.findOneBy({ id });
  }

  existsByCidr(cidr: string): Promise<boolean> {
    return this.repository.existsBy({ cidr });
  }

  count(): Promise<number> {
    return this.repository.count();
  }

  create(data: DeepPartial<IpWhitelistEntry>): IpWhitelistEntry {
    return this.repository.create(data);
  }

  save(entry: IpWhitelistEntry): Promise<IpWhitelistEntry> {
    return this.repository.save(entry);
  }

  async delete(id: string): Promise<void> {
    await this.repository.delete({ id });
  }
}
