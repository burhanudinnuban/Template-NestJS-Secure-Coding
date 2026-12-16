import en from '../../i18n/en/permissions.json' with { type: 'json' };
import id from '../../i18n/id/permissions.json' with { type: 'json' };
import { ALL_PERMISSIONS, isPermission, PERMISSION_GROUPS } from './permission-catalog.js';

type Labels = Record<string, { label?: string; actions?: Record<string, string> } | undefined>;

const TRANSLATIONS: Record<string, Labels> = { id, en };
const ACTION_PATTERN = /^[a-z][a-z-]*$/;

describe('permission catalog', () => {
  it('has unique codes in the form <group>.<action>', () => {
    expect(new Set(ALL_PERMISSIONS).size).toBe(ALL_PERMISSIONS.length);
    for (const [group, permissions] of Object.entries(PERMISSION_GROUPS)) {
      for (const code of Object.values(permissions) as string[]) {
        expect(code.startsWith(`${group}.`), code).toBe(true);
        expect(code.slice(group.length + 1)).toMatch(ACTION_PATTERN);
      }
    }
  });

  it.each(['id', 'en'])('has a "%s" label for every group and permission', (lang) => {
    const translations = TRANSLATIONS[lang] ?? {};
    for (const [group, permissions] of Object.entries(PERMISSION_GROUPS)) {
      expect(translations[group]?.label, `${lang}: ${group}.label`).toBeTruthy();
      for (const code of Object.values(permissions) as string[]) {
        const action = code.slice(group.length + 1);
        expect(translations[group]?.actions?.[action], `${lang}: ${code}`).toBeTruthy();
      }
    }
  });

  it('recognises known codes only', () => {
    expect(isPermission('users.read')).toBe(true);
    expect(isPermission('users.everything')).toBe(false);
  });
});
