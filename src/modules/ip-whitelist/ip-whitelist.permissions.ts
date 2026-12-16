/** Permissions of the IP allow-list module (see `src/modules/access-control/permission-catalog.ts`). */
export const IpWhitelistPermissions = {
  READ: 'ip-whitelist.read',
  MANAGE: 'ip-whitelist.manage',
} as const;
