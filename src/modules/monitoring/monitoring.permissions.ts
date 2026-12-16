/** Permissions of the monitoring module (see `src/modules/access-control/permission-catalog.ts`). */
export const AnalyticsPermissions = {
  /** API traffic dashboard: contains IP addresses and user ids (personal data). */
  READ: 'analytics.read',
} as const;

export const SecurityAlertPermissions = {
  READ: 'security-alerts.read',
  /** Acknowledge / resolve alerts. */
  MANAGE: 'security-alerts.manage',
} as const;
