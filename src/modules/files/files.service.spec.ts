import type { ConfigService } from '@nestjs/config';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface.js';
import type { RequestMeta } from '../../common/interfaces/request-meta.interface.js';
import type { AppConfig } from '../../config/configuration.js';
import type { StorageService } from '../../infrastructure/storage/storage.service.js';
import type { AuditService } from '../audit/audit.service.js';
import type { StoredFile } from './entities/stored-file.entity.js';
import type { FilesRepository } from './files.repository.js';
import { FilesService } from './files.service.js';

const meta: RequestMeta = { ip: null, userAgent: null, requestId: null };
const userPermissions = ['files.read', 'files.write'];
const owner: AuthenticatedUser = {
  id: 'owner-1',
  sessionId: 's1',
  roles: ['user'],
  permissions: userPermissions,
};
const otherUser: AuthenticatedUser = {
  id: 'other-1',
  sessionId: 's2',
  roles: ['user'],
  permissions: userPermissions,
};
/** Any role with `files.manage-all` (e.g. admin) may access every file. */
const admin: AuthenticatedUser = {
  id: 'admin-1',
  sessionId: 's3',
  roles: ['admin'],
  permissions: [...userPermissions, 'files.manage-all'],
};

const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);

function setup() {
  const repository = {
    findById: vi.fn(),
    findPaginated: vi.fn().mockResolvedValue([[], 0]),
    save: vi.fn().mockImplementation((data: Partial<StoredFile>) => ({ id: 'file-1', ...data })),
    softDelete: vi.fn(),
  };
  const storage = { putObject: vi.fn(), getObject: vi.fn(), deleteObject: vi.fn() };
  const audit = { record: vi.fn() };
  const config = {
    get: vi.fn().mockReturnValue({
      maxFileSizeBytes: 1024,
      allowedMimeTypes: ['image/png', 'application/pdf'],
    }),
  };
  const service = new FilesService(
    repository as unknown as FilesRepository,
    storage as unknown as StorageService,
    audit as unknown as AuditService,
    config as unknown as ConfigService<AppConfig, true>,
  );
  return { service, repository, storage };
}

describe('FilesService', () => {
  describe('upload', () => {
    it('stores a valid file under a server-generated key', async () => {
      const { service, storage, repository } = setup();

      await service.upload(
        {
          originalname: '../../etc/passwd.png',
          mimetype: 'image/png',
          size: 10,
          buffer: PNG_BYTES,
        },
        owner,
        meta,
      );

      const { key } = storage.putObject.mock.calls[0][0] as { key: string };
      expect(key).toMatch(/^uploads\/\d{4}\/\d{2}\/[0-9a-f-]{36}$/);
      expect(repository.save).toHaveBeenCalledWith(
        expect.objectContaining({ originalName: 'passwd.png', ownerId: owner.id }),
      );
    });

    it('rejects a file whose content does not match the declared type', async () => {
      const { service, storage } = setup();
      const fakePdf = Buffer.from('<script>alert(1)</script>');

      await expect(
        service.upload(
          {
            originalname: 'x.pdf',
            mimetype: 'application/pdf',
            size: fakePdf.length,
            buffer: fakePdf,
          },
          owner,
          meta,
        ),
      ).rejects.toMatchObject({ code: 'FILE_CONTENT_MISMATCH' });
      expect(storage.putObject).not.toHaveBeenCalled();
    });

    it('rejects a MIME type that is not allowed', async () => {
      const { service } = setup();
      await expect(
        service.upload(
          {
            originalname: 'x.svg',
            mimetype: 'image/svg+xml',
            size: 5,
            buffer: Buffer.from('<svg>'),
          },
          owner,
          meta,
        ),
      ).rejects.toMatchObject({ code: 'FILE_TYPE_NOT_ALLOWED' });
    });

    it('rejects a file that is too large', async () => {
      const { service } = setup();
      await expect(
        service.upload(
          { originalname: 'x.png', mimetype: 'image/png', size: 4096, buffer: PNG_BYTES },
          owner,
          meta,
        ),
      ).rejects.toMatchObject({ code: 'FILE_TOO_LARGE' });
    });
  });

  describe('access control (IDOR)', () => {
    const file = { id: 'file-1', ownerId: owner.id, objectKey: 'uploads/x' } as StoredFile;

    it('returns 404 when another user requests the file', async () => {
      const { service, repository } = setup();
      repository.findById.mockResolvedValue(file);

      await expect(service.getById(file.id, otherUser)).rejects.toMatchObject({
        code: 'FILE_NOT_FOUND',
      });
    });

    it('allows the owner and admins', async () => {
      const { service, repository } = setup();
      repository.findById.mockResolvedValue(file);

      await expect(service.getById(file.id, owner)).resolves.toBe(file);
      await expect(service.getById(file.id, admin)).resolves.toBe(file);
    });

    it('lists only own files for regular users', async () => {
      const { service, repository } = setup();
      const query = { page: 1, limit: 20, skip: 0 };

      await service.list(query, owner);
      expect(repository.findPaginated).toHaveBeenLastCalledWith(query, owner.id);

      await service.list(query, admin);
      expect(repository.findPaginated).toHaveBeenLastCalledWith(query, undefined);
    });
  });
});
