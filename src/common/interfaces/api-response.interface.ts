/**
 * Standard response envelope. EVERY endpoint returns one of these shapes so the
 * frontend can handle responses in a single, predictable way.
 */
export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
  meta?: PaginationMeta;
  requestId: string | null;
}

export interface ApiErrorResponse {
  success: false;
  error: {
    /** Stable, machine-readable code (e.g. `AUTH_INVALID_CREDENTIALS`). */
    code: string;
    /** Human readable, already translated to the request language. */
    message: string;
    /** Optional structured details (e.g. validation errors per field). */
    details?: unknown;
  };
  requestId: string | null;
  timestamp: string;
  path: string;
  /** Only present in development for 5xx errors. Never sent in production. */
  debug?: { name: string; message: string; stack?: string };
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface FieldValidationError {
  field: string;
  messages: string[];
}
