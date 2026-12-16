import { SetMetadata } from '@nestjs/common';

export const SKIP_IP_WHITELIST_KEY = 'security:skipIpWhitelist';

/**
 * Exempts a route (or controller) from the IP allow-list.
 *
 * ONLY for infrastructure endpoints that expose no data and are called by the platform from
 * addresses that change (Kubernetes/Docker health probes). Never use it for business
 * endpoints — add the caller's address to the allow-list instead.
 */
export const SkipIpWhitelist = () => SetMetadata(SKIP_IP_WHITELIST_KEY, true);
