import type { PaginationMeta } from '#common/interfaces/api-response.interface.js';

/**
 * Return this from a controller for list endpoints. The response interceptor turns it into:
 *   { success: true, data: items, meta: { page, limit, total, totalPages } }
 */
export class PaginatedResult<T> {
  constructor(
    readonly items: T[],
    readonly meta: PaginationMeta,
  ) {}

  static of<T>(items: T[], total: number, page: number, limit: number): PaginatedResult<T> {
    return new PaginatedResult(items, {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  }

  /** Converts the items (e.g. entity -> response DTO) while keeping the meta. */
  map<R>(mapper: (item: T) => R): PaginatedResult<R> {
    return new PaginatedResult(this.items.map(mapper), this.meta);
  }
}
