import type { CircuitBreakerOptions, CircuitState } from './http-client.types.js';

/**
 * Minimal circuit breaker.
 *
 *  CLOSED    -> requests flow normally; consecutive failures are counted.
 *  OPEN      -> requests fail fast (the remote service is given time to recover).
 *  HALF_OPEN -> after `resetTimeoutMs`, one trial request is allowed;
 *               success closes the circuit, failure opens it again.
 */
export class CircuitBreaker {
  private state: CircuitState = 'CLOSED';
  private failures = 0;
  private openedAt = 0;

  constructor(
    private readonly options: CircuitBreakerOptions,
    private readonly now: () => number = Date.now,
  ) {}

  get currentState(): CircuitState {
    return this.state;
  }

  get consecutiveFailures(): number {
    return this.failures;
  }

  canRequest(): boolean {
    if (this.state === 'OPEN' && this.now() - this.openedAt >= this.options.resetTimeoutMs) {
      this.state = 'HALF_OPEN';
    }
    return this.state !== 'OPEN';
  }

  recordSuccess(): void {
    this.state = 'CLOSED';
    this.failures = 0;
  }

  recordFailure(): void {
    this.failures += 1;
    if (this.state === 'HALF_OPEN' || this.failures >= this.options.failureThreshold) {
      this.state = 'OPEN';
      this.openedAt = this.now();
    }
  }
}
