import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '../../../common/decorators/public.decorator.js';
import type { AuthenticatedUser } from '../../../common/interfaces/authenticated-user.interface.js';
import { ACCESS_POLICY_KEY, type AccessPolicy } from '../decorators/access-policy.decorator.js';
import { PermissionsGuard } from './permissions.guard.js';

const user: AuthenticatedUser = {
  id: 'u1',
  sessionId: 's1',
  roles: ['user'],
  permissions: ['files.read', 'users.read'],
};

function run(metadata: { public?: boolean; policy?: AccessPolicy }, requestUser = user): boolean {
  const reflector = new Reflector();
  vi.spyOn(reflector, 'getAllAndOverride').mockImplementation((key: unknown) =>
    key === IS_PUBLIC_KEY
      ? metadata.public
      : key === ACCESS_POLICY_KEY
        ? metadata.policy
        : undefined,
  );
  const context = {
    getHandler: () => function handler() {},
    getClass: () => class TestController {},
    switchToHttp: () => ({ getRequest: () => ({ user: requestUser }) }),
  } as unknown as ExecutionContext;
  return new PermissionsGuard(reflector).canActivate(context);
}

describe('PermissionsGuard', () => {
  it('DENIES routes without an access policy (deny by default)', () => {
    expect(() => run({})).toThrow(expect.objectContaining({ code: 'FORBIDDEN' }));
  });

  it('allows @Public() routes', () => {
    expect(run({ public: true })).toBe(true);
  });

  it('allows @Authenticated() routes for any signed-in user', () => {
    expect(run({ policy: { type: 'authenticated' } })).toBe(true);
  });

  it('requires ALL permissions with @RequirePermissions()', () => {
    const policy = (permissions: AccessPolicy & { type: 'permissions' }) =>
      run({ policy: permissions });
    expect(
      policy({ type: 'permissions', mode: 'all', permissions: ['files.read', 'users.read'] }),
    ).toBe(true);
    expect(() =>
      policy({ type: 'permissions', mode: 'all', permissions: ['files.read', 'users.delete'] }),
    ).toThrow(expect.objectContaining({ code: 'FORBIDDEN' }));
  });

  it('requires ONE permission with @RequireAnyPermission()', () => {
    expect(
      run({
        policy: { type: 'permissions', mode: 'any', permissions: ['roles.read', 'users.read'] },
      }),
    ).toBe(true);
    expect(() =>
      run({
        policy: { type: 'permissions', mode: 'any', permissions: ['roles.read', 'menus.read'] },
      }),
    ).toThrow(expect.objectContaining({ code: 'FORBIDDEN' }));
  });
});
