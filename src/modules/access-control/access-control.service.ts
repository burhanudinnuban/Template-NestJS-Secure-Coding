import { Injectable, Logger } from '@nestjs/common';
import { Redis } from 'ioredis';
import { sha256 } from '../../common/security/crypto.util.js';
import { InjectRedis } from '../../infrastructure/redis/redis.constants.js';
import { buildUserAccess, type UserAccess } from './effective-access.js';
import { ALL_PERMISSIONS, isPermission } from './permission-catalog.js';
import { RolesRepository } from './roles.repository.js';

const VERSION_KEY = 'rbac:version';
const CACHE_TTL_SECONDS = 600;
/** Changes whenever a release adds/removes permissions, so old cache entries are ignored. */
const CATALOG_FINGERPRINT = sha256(ALL_PERMISSIONS.join(',')).slice(0, 12);

interface CachedAccess {
  version: string;
  access: UserAccess;
}

/**
 * Resolves what a user may do (roles + effective permissions) on every authenticated request.
 *
 * Results are cached in Redis. Instead of hunting down every affected cache entry when an
 * administrator changes a role, any RBAC change bumps one global version number
 * (`invalidateAll()`); entries written for an older version are ignored. The version is
 * read BEFORE the database, so a concurrent change can never leave a stale entry behind.
 */
@Injectable()
export class AccessControlService {
  private readonly logger = new Logger(AccessControlService.name);

  constructor(
    @InjectRedis() private readonly redis: Redis,
    private readonly roles: RolesRepository,
  ) {}

  async getUserAccess(userId: string): Promise<UserAccess> {
    const [version, cached] = await this.redis.mget(VERSION_KEY, this.cacheKey(userId));
    const currentVersion = `${version ?? '0'}.${CATALOG_FINGERPRINT}`;

    const hit = cached ? this.parse(cached, currentVersion) : null;
    if (hit) {
      return hit;
    }

    const access = buildUserAccess(await this.roles.findByUserId(userId));
    const entry: CachedAccess = { version: currentVersion, access };
    await this.redis.set(this.cacheKey(userId), JSON.stringify(entry), 'EX', CACHE_TTL_SECONDS);
    return access;
  }

  /**
   * Call after EVERY change that affects permissions: role created/edited/deleted,
   * roles of a user changed. Takes effect on the next request of every user.
   */
  async invalidateAll(): Promise<void> {
    await this.redis.incr(VERSION_KEY);
  }

  private parse(raw: string, expectedVersion: string): UserAccess | null {
    try {
      const entry = JSON.parse(raw) as Partial<CachedAccess>;
      if (
        entry.version !== expectedVersion ||
        !Array.isArray(entry.access?.roles) ||
        !Array.isArray(entry.access.permissions)
      ) {
        return null;
      }
      return {
        roles: entry.access.roles,
        permissions: entry.access.permissions.filter(isPermission),
      };
    } catch {
      this.logger.warn('Ignoring a corrupt access cache entry');
      return null;
    }
  }

  private cacheKey(userId: string): string {
    return `rbac:user-access:${userId}`;
  }
}
