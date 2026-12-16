import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type DeepPartial, Repository } from 'typeorm';
import { Menu } from './entities/menu.entity.js';
import type { MenuArea } from './menu.constants.js';

@Injectable()
export class MenusRepository {
  constructor(@InjectRepository(Menu) private readonly repository: Repository<Menu>) {}

  findAll(area?: MenuArea): Promise<Menu[]> {
    return this.repository.find({
      where: area ? { area } : {},
      relations: { roles: true },
      order: { area: 'ASC', sortOrder: 'ASC', code: 'ASC' },
    });
  }

  findActiveByArea(area: MenuArea): Promise<Menu[]> {
    return this.repository.find({ where: { area, isActive: true }, relations: { roles: true } });
  }

  findById(id: string): Promise<Menu | null> {
    return this.repository.findOne({ where: { id }, relations: { roles: true } });
  }

  existsByCode(code: string): Promise<boolean> {
    return this.repository.existsBy({ code });
  }

  hasChildren(id: string): Promise<boolean> {
    return this.repository.existsBy({ parentId: id });
  }

  create(data: DeepPartial<Menu>): Menu {
    return this.repository.create(data);
  }

  save(menu: Menu): Promise<Menu> {
    return this.repository.save(menu);
  }

  async delete(id: string): Promise<void> {
    await this.repository.delete({ id });
  }
}
