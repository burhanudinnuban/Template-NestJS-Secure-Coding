import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../../config/configuration.js';
import type { HttpClientOptions, HttpClientStatus } from './http-client.types.js';
import { ResilientHttpClient } from './resilient-http.client.js';

/**
 * Creates `ResilientHttpClient` instances for third-party integrations and enforces the
 * outbound security policy:
 *  - HTTPS only in production
 *  - the host must be listed in OUTBOUND_ALLOWED_HOSTS (mandatory in production)
 *  - client names are unique, so every integration shows up in the status endpoint
 *
 * @example
 *   this.client = httpClientFactory.create({ name: 'sap-erp', baseUrl: config.baseUrl });
 */
@Injectable()
export class HttpClientFactory {
  private readonly clients = new Map<string, ResilientHttpClient>();

  constructor(private readonly config: ConfigService<AppConfig, true>) {}

  create(options: HttpClientOptions): ResilientHttpClient {
    this.assertAllowed(options);
    if (this.clients.has(options.name)) {
      throw new Error(`HTTP client "${options.name}" already exists — client names must be unique`);
    }

    const client = new ResilientHttpClient(
      {
        ...options,
        maxResponseBytes:
          options.maxResponseBytes ?? this.config.get('outbound.maxResponseBytes', { infer: true }),
      },
      new Logger(`HttpClient:${options.name}`),
    );
    this.clients.set(options.name, client);
    return client;
  }

  /** Health/circuit snapshot of every outbound client (for monitoring). */
  listStatus(): HttpClientStatus[] {
    return [...this.clients.values()].map((client) => client.status());
  }

  private assertAllowed(options: HttpClientOptions): void {
    if (!/^[a-z0-9][a-z0-9-]{1,49}$/.test(options.name)) {
      throw new Error(`Invalid HTTP client name "${options.name}" (use kebab-case)`);
    }
    const url = new URL(options.baseUrl);
    const { isProduction } = this.config.get('app', { infer: true });
    const allowedHosts = this.config.get('outbound.allowedHosts', { infer: true });

    if (url.username || url.password) {
      throw new Error(`[${options.name}] credentials must not be embedded in the base URL`);
    }
    if (isProduction && url.protocol !== 'https:') {
      throw new Error(`[${options.name}] outbound calls must use HTTPS in production`);
    }
    if (isProduction && allowedHosts.length === 0) {
      throw new Error(`[${options.name}] OUTBOUND_ALLOWED_HOSTS must be set in production`);
    }
    if (allowedHosts.length > 0 && !allowedHosts.includes(url.hostname)) {
      throw new Error(`[${options.name}] host "${url.hostname}" is not in OUTBOUND_ALLOWED_HOSTS`);
    }
  }
}
