import { EventEmitter } from 'node:events';
import type { ConfigService } from '@nestjs/config';
import type { NextFunction, Request, Response } from 'express';
import type { AppConfig } from '../../config/configuration.js';
import type { SecurityDetectorService } from './alerts/security-detector.service.js';
import type { ApiAnalyticsService } from './analytics/api-analytics.service.js';
import { UNMATCHED_ROUTE } from './monitoring.types.js';
import { RequestTrackingMiddleware } from './request-tracking.middleware.js';

function setup() {
  const analytics = { track: vi.fn() };
  const detector = { onRequest: vi.fn() };
  const config = { get: vi.fn().mockReturnValue('api') };
  const middleware = new RequestTrackingMiddleware(
    analytics as unknown as ApiAnalyticsService,
    detector as unknown as SecurityDetectorService,
    config as unknown as ConfigService<AppConfig, true>,
  );
  return { middleware, analytics, detector };
}

function exchange(request: Partial<Request>) {
  const response = Object.assign(new EventEmitter(), { statusCode: 200, locals: {} });
  const next = vi.fn() as NextFunction;
  return {
    request: { method: 'GET', path: '/api/v1/users', headers: {}, ...request } as Request,
    response: response as unknown as Response & EventEmitter,
    next,
  };
}

describe('RequestTrackingMiddleware', () => {
  it('records the route template, status, error code and user once the response is sent', () => {
    const { middleware, analytics, detector } = setup();
    const { request, response, next } = exchange({
      method: 'PATCH',
      path: '/api/v1/users/8d0c5f7e',
      ip: '10.0.0.1',
    });

    middleware.handle(request, response, next);
    expect(next).toHaveBeenCalledOnce();
    expect(analytics.track).not.toHaveBeenCalled();

    Object.assign(request, {
      route: { path: '/api/v1/users/:id' },
      user: { id: 'user-1' },
    });
    response.statusCode = 403;
    response.locals.errorCode = 'PERMISSION_DENIED';
    response.emit('finish');

    const expected = expect.objectContaining({
      method: 'PATCH',
      route: '/api/v1/users/:id',
      statusCode: 403,
      errorCode: 'PERMISSION_DENIED',
      userId: 'user-1',
      ip: '10.0.0.1',
    });
    expect(analytics.track).toHaveBeenCalledWith(expected);
    expect(detector.onRequest).toHaveBeenCalledWith(expected);
  });

  it.each([
    ['outside every router', undefined],
    ["caught by Nest's 404 handler", { path: '*path' }],
  ])('never stores the raw URL of a request that matched no route (%s)', (_case, route) => {
    const { middleware, analytics } = setup();
    const { request, response, next } = exchange({ path: '/api/v1/secret-token-in-path' });

    middleware.handle(request, response, next);
    Object.assign(request, { route });
    response.statusCode = 404;
    response.emit('finish');

    expect(analytics.track).toHaveBeenCalledWith(
      expect.objectContaining({ route: UNMATCHED_ROUTE, userId: null, errorCode: null }),
    );
  });

  it('skips health checks and CORS preflights', () => {
    const { middleware, analytics } = setup();

    for (const request of [
      { path: '/api/health/ready' },
      { method: 'OPTIONS', path: '/api/v1/users' },
    ]) {
      const { request: req, response, next } = exchange(request);
      middleware.handle(req, response, next);
      response.emit('finish');
      expect(next).toHaveBeenCalledOnce();
    }

    expect(analytics.track).not.toHaveBeenCalled();
  });
});
