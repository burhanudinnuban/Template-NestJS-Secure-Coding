/** Permissions of the files module (see `src/modules/access-control/permission-catalog.ts`). */
export const FilePermissions = {
  /** List and download your own files. */
  READ: 'files.read',
  /** Upload and delete your own files. */
  WRITE: 'files.write',
  /** See, download and delete the files of EVERY user. */
  MANAGE_ALL: 'files.manage-all',
} as const;
