import { Inject } from '@nestjs/common';

export const REDIS_CLIENT = Symbol('REDIS_CLIENT');

/**
 * Injects the shared ioredis client.
 *
 * @example
 *   constructor(@InjectRedis() private readonly redis: Redis) {}
 */
export const InjectRedis = () => Inject(REDIS_CLIENT);
