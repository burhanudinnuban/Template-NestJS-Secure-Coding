import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface.js';
import type { RequestMeta } from '../../common/interfaces/request-meta.interface.js';
import type { AuditService } from '../audit/audit.service.js';
import type { IpWhitelistEntry } from './entities/ip-whitelist-entry.entity.js';
import type { IpAccessService, IpRuleInput } from './ip-access.service.js';
import type { IpWhitelistRepository } from './ip-whitelist.repository.js';
import { IpWhitelistService, MAX_IP_WHITELIST_ENTRIES } from './ip-whitelist.service.js';

const admin: AuthenticatedUser = {
  id: 'a1',
  sessionId: 's1',
  roles: ['superadmin'],
  permissions: ['ip-whitelist.manage'],
};
const metaFrom = (ip: string | null): RequestMeta => ({ ip, userAgent: null, requestId: 'r1' });

const entry = (overrides: Partial<IpWhitelistEntry> = {}): IpWhitelistEntry =>
  ({
    id: 'e1',
    cidr: '203.0.113.0/24',
    label: 'Kantor cabang',
    description: null,
    isActive: true,
    expiresAt: null,
    ...overrides,
  }) as IpWhitelistEntry;

function setup(stored: IpWhitelistEntry[] = [], options: { coveredByMaster?: boolean } = {}) {
  const repository = {
    findById: vi.fn((id: string) => Promise.resolve(stored.find((e) => e.id === id) ?? null)),
    findEffective: vi.fn(() =>
      Promise.resolve(
        stored
          .filter((e) => e.isActive)
          .map(({ id, cidr, expiresAt }) => ({ id, cidr, expiresAt })),
      ),
    ),
    existsByCidr: vi.fn((cidr: string) => Promise.resolve(stored.some((e) => e.cidr === cidr))),
    count: vi.fn(() => Promise.resolve(stored.length)),
    create: vi.fn((data: Partial<IpWhitelistEntry>) => data),
    save: vi.fn((data: Partial<IpWhitelistEntry>) => Promise.resolve({ id: 'new', ...data })),
    delete: vi.fn(),
  };
  // Simplified access check: master = 127.0.0.1, entries match on exact /32 or the /24 prefix.
  const ipAccess = {
    enabled: true,
    invalidate: vi.fn(),
    isCoveredByMaster: vi.fn(() => options.coveredByMaster ?? false),
    isAllowedWith: vi.fn(
      (ip: string | null, entries: IpRuleInput[]) =>
        ip === '127.0.0.1' ||
        entries.some((e) => ip !== null && e.cidr.startsWith(ip.split('.').slice(0, 3).join('.'))),
    ),
  };
  const audit = { record: vi.fn() };
  const service = new IpWhitelistService(
    repository as unknown as IpWhitelistRepository,
    ipAccess as unknown as IpAccessService,
    audit as unknown as AuditService,
  );
  return { service, repository, ipAccess, audit };
}

describe('IpWhitelistService', () => {
  it('stores the canonical network, audits and reloads the allow-list', async () => {
    const { service, repository, ipAccess, audit } = setup();
    const created = await service.create(
      { cidr: '::ffff:198.51.100.7', label: 'Partner' },
      admin,
      metaFrom('127.0.0.1'),
    );
    expect(created.cidr).toBe('198.51.100.7/32');
    expect(repository.save).toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'ip-whitelist.created' }),
    );
    expect(ipAccess.invalidate).toHaveBeenCalled();
  });

  it('rejects duplicates, networks inside the master list and past expiry times', async () => {
    await expect(
      setup([entry()]).service.create(
        { cidr: '203.0.113.0/24', label: 'x' },
        admin,
        metaFrom(null),
      ),
    ).rejects.toMatchObject({ code: 'IP_WHITELIST_DUPLICATE' });
    await expect(
      setup([], { coveredByMaster: true }).service.create(
        { cidr: '127.0.0.1', label: 'x' },
        admin,
        metaFrom(null),
      ),
    ).rejects.toMatchObject({ code: 'IP_WHITELIST_COVERED_BY_MASTER' });
    await expect(
      setup().service.create(
        { cidr: '198.51.100.0/24', label: 'x', expiresAt: '2000-01-01T00:00:00Z' },
        admin,
        metaFrom(null),
      ),
    ).rejects.toMatchObject({ code: 'IP_WHITELIST_EXPIRY_IN_PAST' });
  });

  it('enforces the maximum number of entries', async () => {
    const { service, repository } = setup();
    repository.count.mockResolvedValue(MAX_IP_WHITELIST_ENTRIES);
    await expect(
      service.create({ cidr: '198.51.100.0/24', label: 'x' }, admin, metaFrom(null)),
    ).rejects.toMatchObject({ code: 'IP_WHITELIST_LIMIT_REACHED' });
  });

  it('refuses to delete the entry the administrator is connected through', async () => {
    const { service, repository } = setup([entry()]);
    await expect(service.remove('e1', admin, metaFrom('203.0.113.50'))).rejects.toMatchObject({
      code: 'IP_WHITELIST_SELF_LOCKOUT',
    });
    expect(repository.delete).not.toHaveBeenCalled();
  });

  it('refuses to deactivate the entry the administrator is connected through', async () => {
    const { service, repository } = setup([entry()]);
    await expect(
      service.update('e1', { isActive: false }, admin, metaFrom('203.0.113.50')),
    ).rejects.toMatchObject({ code: 'IP_WHITELIST_SELF_LOCKOUT' });
    expect(repository.save).not.toHaveBeenCalled();
  });

  it('allows the change when the administrator stays allowed (master or other entry)', async () => {
    const { service, repository } = setup([entry()]);
    await service.remove('e1', admin, metaFrom('127.0.0.1'));
    expect(repository.delete).toHaveBeenCalledWith('e1');
  });

  it('updates fields explicitly and audits before/after', async () => {
    const { service, audit } = setup([entry()]);
    const saved = await service.update(
      'e1',
      { label: 'Kantor pusat', cidr: '203.0.113.0/24' },
      admin,
      metaFrom('127.0.0.1'),
    );
    expect(saved.label).toBe('Kantor pusat');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'ip-whitelist.updated' }),
    );
  });

  it('returns 404 for unknown entries', async () => {
    await expect(setup().service.getById('missing')).rejects.toMatchObject({
      code: 'IP_WHITELIST_NOT_FOUND',
    });
  });
});
