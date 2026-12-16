import type { SUPPORTED_LANGUAGES } from '../../infrastructure/i18n/app-i18n.module.js';

/** Where a menu is shown: the public website header or the sidebar after login. */
export const MENU_AREAS = ['public', 'dashboard'] as const;
export type MenuArea = (typeof MENU_AREAS)[number];

/**
 * Icon names the frontend can render (`src/components/atoms/Icon` there).
 * Add a name here AND in the frontend icon set.
 */
export const MENU_ICONS = [
  'home',
  'dashboard',
  'users',
  'shield',
  'menu',
  'folder',
  'file',
  'user',
  'settings',
  'info',
  'mail',
  'link',
  'chart',
  'briefcase',
  'building',
  'clipboard',
  'globe',
] as const;

/** One label per supported language, e.g. `{ id: 'Pengguna', en: 'Users' }`. */
export type MenuLabels = Record<(typeof SUPPORTED_LANGUAGES)[number], string>;

export const MENU_LABEL_MAX_LENGTH = 60;
export const MENU_PATH_MAX_LENGTH = 500;
