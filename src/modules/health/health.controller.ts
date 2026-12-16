import { Controller, Get, VERSION_NEUTRAL } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  HealthCheck,
  HealthCheckService,
  HealthIndicatorService,
  TypeOrmHealthIndicator,
} from '@nestjs/terminus';
import { SkipThrottle } from '@nestjs/throttler';
import { Redis } from 'ioredis';
import { Public, SkipIpWhitelist, SkipResponseTransform } from '../../common/decorators/index.js';
import { InjectRedis } from '../../infrastructure/redis/redis.constants.js';
import { StorageService } from '../../infrastructure/storage/storage.service.js';

/**
 * Health endpoints for Docker / Kubernetes probes:
 *   GET /api/health/live   -> the process is running (liveness)
 *   GET /api/health/ready  -> dependencies are reachable (readiness)
 *
 * Details of failing dependencies are NOT exposed to the client (only logged).
 * Exempt from the IP allow-list: probes come from the orchestrator (changing node addresses)
 * and the endpoints return no data. The frontend BFF does not expose them to browsers.
 */
@ApiTags('Health')
@Public()
@SkipIpWhitelist()
@SkipThrottle()
@SkipResponseTransform()
@Controller({ path: 'health', version: VERSION_NEUTRAL })
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly indicators: HealthIndicatorService,
    private readonly database: TypeOrmHealthIndicator,
    private readonly storage: StorageService,
    @InjectRedis() private readonly redis: Redis,
  ) {}

  @Get('live')
  live(): { status: 'ok' } {
    return { status: 'ok' };
  }

  @Get('ready')
  @HealthCheck()
  ready() {
    return this.health.check([
      () => this.database.pingCheck('database').withTimeout(3_000),
      () => this.indicators.check('redis').attempt(() => this.redis.ping()),
      () => this.indicators.check('storage').attempt(() => this.storage.ping()),
    ]);
  }
}
