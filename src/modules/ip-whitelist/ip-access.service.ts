import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import {
  type IpAddress,
  type IpNetwork,
  networkContains,
  networkCovers,
  parseIpAddress,
  parseIpNetwork,
} from '../../common/security/ip-address.util.js';
import type { AppConfig } from '../../config/configuration.js';
import { InjectRedis } from '../../infrastructure/redis/redis.constants.js';
import type { IpAccessSource } from './dto/ip-whitelist-entry-response.dto.js';
import { IpWhitelistRepository } from './ip-whitelist.repository.js';

const VERSION_KEY = 'ip-whitelist:version';
/** How often each instance asks Redis whether another instance changed the list. */
const VERSION_CHECK_INTERVAL_MS = 2_000;
/** Full reload from the database even without a change signal (Redis down, missed signal). */
const FULL_RELOAD_INTERVAL_MS = 60_000;
/** After a failed reload, wait this long before trying the database again. */
const RETRY_AFTER_FAILURE_MS = 5_000;

interface Rule {
  network: IpNetwork;
  /** Epoch milliseconds, or null for no expiry. */
  expiresAt: number | null;
}

/** An allow-list entry as far as the access decision is concerned. */
export interface IpRuleInput {
  cidr: string;
  expiresAt: Date | null;
}

/**
 * Decides whether a client IP may call the API: master list (environment) + active database
 * entries.
 *
 * The database entries are kept IN MEMORY, so the check costs no I/O per request:
 *  - a change on this instance reloads the list immediately (`invalidate()`);
 *  - other instances see a Redis version counter change within VERSION_CHECK_INTERVAL_MS;
 *  - every instance reloads from the database at least every FULL_RELOAD_INTERVAL_MS,
 *    so a lost signal or a Redis outage only delays changes, it never stops them;
 *  - expiry is evaluated on every request, so temporary access ends on time.
 *
 * FAIL CLOSED: if the database cannot be read, the last successfully loaded list is kept;
 * if nothing was ever loaded, only the master list is allowed.
 */
@Injectable()
export class IpAccessService implements OnApplicationBootstrap {
  private readonly logger = new Logger(IpAccessService.name);
  readonly enabled: boolean;
  /** Canonical master entries, for display. */
  readonly masterEntries: readonly string[];
  private readonly master: readonly IpNetwork[];

  private rules: readonly Rule[] = [];
  private loadedVersion: string | null = null;
  private nextReloadAt = 0;
  private nextVersionCheckAt = 0;
  private reloading: Promise<void> | null = null;

  constructor(
    config: ConfigService<AppConfig, true>,
    private readonly repository: IpWhitelistRepository,
    @InjectRedis() private readonly redis: Redis,
  ) {
    const { enabled, master } = config.get('ipWhitelist', { infer: true });
    this.enabled = enabled;
    // Already validated at startup (env.schema.ts); invalid entries can never be allowed.
    this.master = master.map((entry) => parseIpNetwork(entry)).filter((n) => n !== null);
    this.masterEntries = master;
  }

  async onApplicationBootstrap(): Promise<void> {
    if (this.enabled) {
      await this.reload();
      this.logger.log(
        `IP allow-list enabled: ${this.master.length} master + ${this.rules.length} database entries`,
      );
    } else {
      this.logger.warn('IP allow-list is DISABLED (IP_WHITELIST_ENABLED=false)');
    }
  }

  /**
   * How the IP is allowed, or null when it is not. `disabled` = the feature is switched off.
   * Accepts `request.ip` as-is (undefined/garbage = not allowed).
   */
  async check(ip: string | undefined | null): Promise<IpAccessSource | null> {
    if (!this.enabled) {
      return 'disabled';
    }
    const address = parseIpAddress(ip);
    if (!address) {
      return null;
    }
    if (this.isMaster(address)) {
      return 'master';
    }
    await this.ensureFresh();
    return matches(this.rules, address, Date.now()) ? 'database' : null;
  }

  /**
   * Would `ip` still be allowed if the database contained exactly `entries`?
   * Used to refuse changes that would lock the administrator out.
   */
  isAllowedWith(ip: string | null, entries: readonly IpRuleInput[]): boolean {
    if (!this.enabled) {
      return true;
    }
    const address = parseIpAddress(ip);
    if (!address) {
      return false;
    }
    return this.isMaster(address) || matches(toRules(entries), address, Date.now());
  }

  /** True when the network is completely inside a master entry (adding it would be pointless). */
  isCoveredByMaster(network: IpNetwork): boolean {
    return this.master.some((master) => networkCovers(master, network));
  }

  /** Call after every change of the database entries. */
  async invalidate(): Promise<void> {
    try {
      await this.redis.incr(VERSION_KEY);
    } catch (error) {
      this.logger.warn(
        { err: error },
        'Could not publish the IP allow-list change; other instances pick it up at their next full reload',
      );
    }
    // A reload that started before the change may have read the old rows: let it finish,
    // then load again.
    await this.reloading;
    this.nextReloadAt = 0;
    await this.reload();
  }

  private isMaster(address: IpAddress): boolean {
    return this.master.some((network) => networkContains(network, address));
  }

  private async ensureFresh(): Promise<void> {
    const now = Date.now();
    if (now >= this.nextReloadAt) {
      await this.reload();
      return;
    }
    if (now < this.nextVersionCheckAt) {
      return;
    }
    // Set before awaiting: concurrent requests do not all ask Redis at the same time.
    this.nextVersionCheckAt = now + VERSION_CHECK_INTERVAL_MS;
    const version = await this.readVersion();
    if (version !== null && version !== this.loadedVersion) {
      await this.reload();
    }
  }

  /** One reload at a time; concurrent callers wait for the same one. */
  private reload(): Promise<void> {
    this.reloading ??= this.load().finally(() => {
      this.reloading = null;
    });
    return this.reloading;
  }

  private async load(): Promise<void> {
    try {
      // Version BEFORE the rows: a change made during the load bumps it again, so the next
      // version check reloads.
      const version = await this.readVersion();
      const entries = await this.repository.findEffective();
      this.rules = toRules(entries, (cidr) =>
        this.logger.warn(`Ignoring an invalid IP allow-list entry: ${cidr}`),
      );
      this.loadedVersion = version;
      const now = Date.now();
      this.nextReloadAt = now + FULL_RELOAD_INTERVAL_MS;
      this.nextVersionCheckAt = now + VERSION_CHECK_INTERVAL_MS;
    } catch (error) {
      this.logger.error(
        { err: error },
        'Could not load the IP allow-list from the database; keeping the previous list',
      );
      this.nextReloadAt = Date.now() + RETRY_AFTER_FAILURE_MS;
    }
  }

  private async readVersion(): Promise<string | null> {
    try {
      return (await this.redis.get(VERSION_KEY)) ?? '0';
    } catch (error) {
      this.logger.warn({ err: error }, 'Could not read the IP allow-list version from Redis');
      return null;
    }
  }
}

function toRules(
  entries: readonly IpRuleInput[],
  onInvalid?: (cidr: string) => void,
): readonly Rule[] {
  return entries.flatMap((entry) => {
    const network = parseIpNetwork(entry.cidr);
    if (!network) {
      onInvalid?.(entry.cidr);
      return [];
    }
    return [{ network, expiresAt: entry.expiresAt ? entry.expiresAt.getTime() : null }];
  });
}

function matches(rules: readonly Rule[], address: IpAddress, now: number): boolean {
  return rules.some(
    (rule) =>
      (rule.expiresAt === null || rule.expiresAt > now) && networkContains(rule.network, address),
  );
}
