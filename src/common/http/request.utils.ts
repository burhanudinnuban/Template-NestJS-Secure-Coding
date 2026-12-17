import type { Request } from 'express';
import type { AuthenticatedUser } from '#common/interfaces/authenticated-user.interface.js';
import type { RequestMeta } from '#common/interfaces/request-meta.interface.js';

/** Express request after `JwtAuthGuard` has run. */
export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

const MAX_USER_AGENT_LENGTH = 255;

/** The request id generated (or validated) by the logger middleware. */
export function getRequestId(request: Request): string | null {
  const id: unknown = request.id;
  return typeof id === 'string' && id.length > 0 ? id : null;
}

/** Path without the query string — query strings may contain sensitive data. */
export function getSafePath(request: Request): string {
  // `||`: test doubles may only set `url`.
  return (request.originalUrl || request.url).split('?')[0] ?? '/';
}

export function getRequestMeta(request: Request): RequestMeta {
  const userAgent = request.get('user-agent');
  return {
    // `request.ip` honours the `trust proxy` setting, so X-Forwarded-For is only
    // trusted when the app is configured to run behind a known proxy.
    ip: request.ip ?? null,
    userAgent: userAgent ? userAgent.slice(0, MAX_USER_AGENT_LENGTH) : null,
    requestId: getRequestId(request),
  };
}

/** Reads a single cookie from the raw `Cookie` header (no extra middleware needed). */
export function getCookie(request: Request, name: string): string | undefined {
  const header = request.headers.cookie;
  if (!header) {
    return undefined;
  }
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator === -1 || part.slice(0, separator).trim() !== name) {
      continue;
    }
    const raw = part.slice(separator + 1).trim();
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return undefined;
}
