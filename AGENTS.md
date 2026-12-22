# Aturan untuk AI Assistant — Backend

File ini dibaca otomatis oleh AI coding assistant (Claude Code lewat `CLAUDE.md`, serta Codex, Cursor,
GitHub Copilot, dan tool lain yang mendukung `AGENTS.md`). Ikuti aturan di bawah setiap kali menambah
modul, endpoint, field, atau integrasi. Jika permintaan bertentangan dengan aturan ini, **tanya dulu,
jangan menebak**. Detail lengkap ada di `docs/`; file ini adalah ringkasan yang wajib dipatuhi.

## 1. Tentang repo

Base code backend standar **secure coding PT Waskita Karya**: NestJS 12 (ESM, `module: nodenext`),
TypeORM + PostgreSQL 17, Redis, MinIO (S3), BullMQ, ClamAV, i18n `id`/`en`. Arsitektur modular monolith:
`Controller → Service → Repository`, satu fitur = satu folder di `src/modules/`.

## 2. Perintah

| Perintah | Kapan |
| --- | --- |
| `npm run generate:module -- <nama-tunggal>` | **Modul CRUD baru** (opsi `--plural <jamak>` untuk jamak tak beraturan) |
| `npm run generate:integration -- <nama> [--webhook]` | Integrasi pihak ketiga baru |
| `npm run migration:generate -- <NamaDeskriptif>` | Setelah entity berubah; lalu **review SQL**-nya |
| `npm run migration:run` | Menjalankan migration |
| `npm run api:contract:update` | Setelah endpoint/DTO berubah; commit `api-contract/openapi.json` |
| `npm run check` | **Wajib lulus sebelum selesai**: format, lint, typecheck, test |
| `npm test -- <path>` | Test satu file/folder |
| `npm run audit:deps` | Harus 0 kerentanan high/critical |

`migration:generate`, `migration:run`, dan `seed` menjalankan `nest build` ke `dist/`, folder yang juga
dipakai `npm run start:dev`. Jangan menjalankannya saat watcher hidup tanpa memberi tahu developer.

## 3. Alur menambah modul baru

1. **Pakai generator**: `npm run generate:module -- work-order`. Jangan menulis modul CRUD dari nol.
   Generator membuat module, controller, service, repository, errors, permissions, entity, DTO, test,
   dan i18n. Ia juga mendaftarkan modul di `src/modules/index.ts`, permission di `permission-catalog.ts`
   dan `i18n/{id,en}/permissions.json`, serta aksi audit di `audit-action.enum.ts`.
2. Sesuaikan entity dan DTO dengan kebutuhan domain.
3. Tambah aturan bisnis di service, termasuk cek kepemilikan data bila datanya milik user.
4. `npm run migration:generate -- CreateWorkOrdersTable` → review SQL → `npm run migration:run`.
5. Lengkapi teks di `src/i18n/{id,en}/<modul>.json` (kunci sama di kedua bahasa).
6. Unit test untuk aturan bisnis dan keamanan baru (`*.service.spec.ts`).
7. `npm run api:contract:update`, lalu `npm run check`.
8. Bila ada tampilannya: lanjut di repo frontend (`npm run generate:feature -- work-orders`).

Jangan menghapus komentar marker `// <generator:...>`; generator menyisipkan kode di sana.

Field baru di entity yang sudah ada: kolom baru wajib `nullable: true` atau punya `default`; di DTO input
jadikan **opsional**. Rename, ubah tipe, atau hapus kolom memakai pola expand → migrate → contract
(`docs/API-VERSIONING.md`).

## 4. Struktur dan penamaan

```text
src/modules/<jamak-kebab>/              mis. work-orders/
├── <jamak>.module.ts                   wiring
├── <jamak>.controller.ts               HTTP saja: route, permission, Swagger, map ke Response DTO
├── <jamak>.service.ts                  aturan bisnis, cek kepemilikan, audit, event
├── <jamak>.repository.ts               SATU-SATUNYA tempat query database
├── <jamak>.errors.ts                   error bisnis (kode stabil + kunci i18n)
├── <jamak>.permissions.ts              kode permission `<grup>.<aksi>`
├── <jamak>.service.spec.ts             unit test, di samping file yang dites
├── entities/<tunggal>.entity.ts        tabel (snake_case jamak)
├── dto/create-|update-|query-|<tunggal>-response.dto.ts
└── events/                             domain event (opsional)
src/common/          dipakai banyak modul (decorator, DTO dasar, validasi, security util)
src/config/          env schema (zod) — setiap env baru wajib dideklarasikan di sini
src/infrastructure/  database, redis, storage, queue, logger, http-client, malware-scan
src/integrations/    sistem pihak ketiga (port/adapter)
src/i18n/{id,en}/    teks pesan & error
```

- File `kebab-case`, class `PascalCase`, fungsi/variabel `camelCase`, konstanta `UPPER_SNAKE_CASE`.
  Satu class per file.
- Kode yang hanya dipakai satu modul tinggal di modul itu. Kode yang dipakai dua modul atau lebih pindah
  ke `src/common/`.
- Contoh acuan: `modules/users` (CRUD lengkap), `modules/files` (cek kepemilikan/IDOR, upload aman),
  `integrations/notification` (adapter + queue), `modules/auth/mfa` (alur sensitif).

## 5. Import

- Proyek ESM: import relatif dan alias **wajib** berakhiran `.js` (`./dto/create-user.dto.js`).
- Di dalam modul yang sama: path relatif. Keluar modul: alias `#common/…`, `#config/…`,
  `#infrastructure/…`, `#modules/<nama>/…`, `#integrations/…`. ESLint menolak `../../`.
- Tipe saja → `import type`.
- Butuh service modul lain → modul itu `exports: [XxxService]`, modul pemakai meng-import modulnya.
  Efek samping → domain event (`@OnEvent`). Pekerjaan lambat → queue BullMQ.

## 6. Aturan wajib

### Endpoint dan otorisasi

- Controller: `@Controller({ path: '<jamak>', version: '1' })`.
- Setiap handler **wajib** punya satu kebijakan akses: `@RequirePermissions(...)`,
  `@RequireAnyPermission(...)`, `@Authenticated()`, atau `@Public()`. `@Public()` wajib diberi komentar
  alasan. Handler tanpa kebijakan ditolak 403.
- Cek **permission**, jangan pernah nama role (`role === 'admin'`).
- Permission baru: tambah di `<modul>.permissions.ts`, daftarkan di `permission-catalog.ts`, label di
  `i18n/{id,en}/permissions.json`.
- Endpoint yang mengubah **konfigurasi sistem** (keamanan, database, koneksi/API): tambahkan
  permission-nya ke `SUPERADMIN_ONLY_PERMISSIONS`. Flow aplikasi biasa jangan dimasukkan ke sana.
- Data milik user: cek kepemilikan di service; jika tidak berhak jawab **404** (contoh `FilesService`).
- Operasi sensitif (create/update/delete, perubahan akses) dicatat dengan `AuditService.record`; aksi
  audit baru ditambahkan ke `AuditAction`.
- Endpoint publik yang bisa diotomasi (login, registrasi, formulir) memakai `@RequireCaptcha()`.
- Jangan memakai `@SkipIpWhitelist()` tanpa persetujuan security review.

### Input dan output

- Semua input lewat DTO `class-validator` dengan pesan `msg('...')`; ID lewat `ParseUUIDPipe`.
- DTO update = `PartialType(CreateDto)`; jangan menduplikasi field.
- Kembalikan Response DTO (`XxxResponseDto.fromEntity`), **jangan** entity.
- Jangan `Object.assign(entity, dto)` atau spread body ke entity; assign field satu per satu.
- Jangan menerima field sensitif dari klien (`ownerId`, `role`, `isActive`) kecuali endpoint admin yang
  memang untuk itu.
- Error bisnis: `throw XxxErrors.something()` dari `<modul>.errors.ts`. Jangan `throw new Error()` ke
  klien, jangan mengirim `error.message`/stack trace library.

### Database

- Query hanya di repository, selalu ber-parameter (`:nama`). Sorting dinamis lewat allow-list kolom.
  Jangan menggabungkan string input ke SQL.
- Entity turunan `AppBaseEntity` atau `SoftDeletableEntity`; nama kolom `snake_case` lewat `name:`;
  index untuk foreign key dan kolom filter/sort.
- Skema hanya berubah lewat migration bernama deskriptif. Jangan `synchronize`, jangan mengedit migration
  yang sudah dijalankan, jangan mengubah/menghapus isi `audit_logs`.
- Banyak penulisan yang harus konsisten → satu transaksi.

### Rahasia, log, file, integrasi

- Env baru → `src/config/env.schema.ts` + `.env.example`. Di modul, baca konfigurasi lewat
  `ConfigService` (sudah tervalidasi), bukan `process.env`. Integrasi memakai
  `defineIntegrationConfig`.
- Jangan menulis rahasia di kode, log, atau pesan error. Jangan log password, token, cookie, header
  `Authorization`, atau isi file. Pakai `Logger` Nest, bukan `console`.
- Upload hanya lewat pipeline `FilesService` (allow-list MIME, magic number, antivirus, key dari
  server). Jangan izinkan SVG/HTML; jangan memakai nama file dari user sebagai path.
- HTTP keluar hanya lewat `HttpClientFactory` (timeout, retry, allow-list host). Webhook masuk wajib
  `WebhookVerifier.verify()` + `claimEvent()`.

### Kualitas

- TypeScript strict: tanpa `any` tanpa alasan, tanpa `@ts-ignore`.
- Jangan menonaktifkan aturan ESLint, kecuali per baris dengan alasan:
  `// eslint-disable-next-line <aturan> -- <alasan>`.
- Komentar kode dalam bahasa Inggris dan menjelaskan **mengapa**. Dokumentasi di `docs/` berbahasa
  Indonesia.
- Dependency baru hanya bila perlu, dengan alasan (pemeliharaan, lisensi, `npm audit` bersih).

## 7. Test

- Vitest dengan globals (`describe`, `it`, `expect`, `vi`). **Jangan** `import ... from 'vitest'`
  (ditolak ESLint).
- Unit test di samping file (`x.service.spec.ts`). E2E di `src/test/app.e2e-spec.ts`
  (`npm run test:e2e`; butuh `docker compose up -d`, `npm run migration:run`, dan `npm run seed`).
- Setiap aturan bisnis dan aturan keamanan baru punya test, termasuk kasus ditolak (tanpa permission,
  bukan pemilik → 404, input tidak valid).

## 8. Definition of Done

- [ ] Endpoint punya kebijakan akses; permission terdaftar di katalog + label id/en
- [ ] Input lewat DTO tervalidasi; output lewat Response DTO
- [ ] Kepemilikan data dicek (anti IDOR); operasi sensitif tercatat di audit log
- [ ] Query hanya di repository dan ber-parameter
- [ ] Migration di-review dan hanya *expand* (tanpa DROP/RENAME/ubah tipe/NOT NULL tanpa default)
- [ ] Teks untuk user di i18n `id` dan `en`
- [ ] Unit test lulus; `api-contract/openapi.json` diperbarui jika API berubah
- [ ] `npm run check` lulus dan `npm run audit:deps` bersih; laporkan hasilnya apa adanya

## 9. Dokumen rujukan

| Topik | Dokumen |
| --- | --- |
| Arsitektur, lapisan, RBAC | `docs/ARCHITECTURE.md` |
| Standar secure coding + checklist PR | `docs/SECURE-CODING.md` |
| Menambah modul, field, permission | `docs/ADDING-A-MODULE.md` |
| Peta folder, snippet `be-`, alias import | `docs/MANUAL-CODING.md` |
| Versioning API, perubahan kolom | `docs/API-VERSIONING.md` |
| Integrasi pihak ketiga | `docs/THIRD-PARTY-INTEGRATION.md` |
| MFA, audit, CAPTCHA, antivirus | `docs/SECURITY-FEATURES.md` |
