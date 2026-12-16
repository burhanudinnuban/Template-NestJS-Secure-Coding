import { type CanActivate, type ExecutionContext, Injectable, Logger } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { SKIP_IP_WHITELIST_KEY } from '../../../common/decorators/skip-ip-whitelist.decorator.js';
import { getRequestId, getSafePath } from '../../../common/http/request.utils.js';
import { IpAccessService } from '../ip-access.service.js';
import { IpWhitelistErrors } from '../ip-whitelist.errors.js';

/** Log at most one denial per IP per window, so a flood of blocked requests cannot flood the log. */
const LOG_WINDOW_MS = 60_000;
const MAX_TRACKED_IPS = 1_000;

/**
 * Global guard — runs FIRST (before rate limiting and authentication): only clients whose IP
 * is on the allow-list (IP_WHITELIST_MASTER in the environment + database entries) may call
 * the API. Everyone else gets 403 `IP_NOT_ALLOWED`, without any detail.
 *
 * The IP is `request.ip`, which honours APP_TRUST_PROXY: X-Forwarded-For is only believed
 * when the request comes from a trusted proxy (the frontend BFF), so clients cannot spoof it.
 */
@Injectable()
export class IpWhitelistGuard implements CanActivate {
  private readonly logger = new Logger(IpWhitelistGuard.name);
  private readonly lastLogged = new Map<string, { at: number; suppressed: number }>();

  constructor(
    private readonly reflector: Reflector,
    private readonly ipAccess: IpAccessService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!this.ipAccess.enabled || context.getType() !== 'http') {
      return true;
    }
    const skip = this.reflector.getAllAndOverride<boolean>(SKIP_IP_WHITELIST_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (skip) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    if (await this.ipAccess.check(request.ip)) {
      return true;
    }
    this.logDenied(request);
    throw IpWhitelistErrors.notAllowed();
  }

  private logDenied(request: Request): void {
    const ip = request.ip ?? 'unknown';
    const now = Date.now();
    const previous = this.lastLogged.get(ip);
    if (previous && now - previous.at < LOG_WINDOW_MS) {
      previous.suppressed += 1;
      return;
    }
    if (this.lastLogged.size >= MAX_TRACKED_IPS) {
      this.lastLogged.clear();
    }
    this.lastLogged.set(ip, { at: now, suppressed: 0 });
    this.logger.warn(
      {
        ip,
        requestId: getRequestId(request),
        method: request.method,
        path: getSafePath(request),
        suppressedSinceLastLog: previous?.suppressed ?? 0,
      },
      'Request blocked by the IP allow-list',
    );
  }
}
