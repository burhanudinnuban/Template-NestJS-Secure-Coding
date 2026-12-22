# Secure Backend — NestJS

Base code backend standar **secure coding PT Waskita Karya**. Dipakai sebagai titik awal setiap
layanan backend baru agar keamanan, struktur, dan cara kerja tim seragam sejak hari pertama.

| Kebutuhan | Teknologi |
| --- | --- |
| Framework | NestJS 12 (ESM, TypeScript 6, Express) |
| Database | PostgreSQL 17 + TypeORM 1.x (migration, tanpa `synchronize`) |
| Cache, session, rate limit, queue | Redis 7 (ioredis) + BullMQ |
| Object storage | MinIO (S3 API, AWS SDK v3 — bisa diganti AWS S3 / Ceph tanpa ubah kode bisnis) |
| Multi bahasa | `nestjs-i18n` — Bahasa Indonesia (default) & English |
| Dokumentasi API | Swagger/OpenAPI — **hanya development** |
| Logging | Pino (JSON terstruktur, redaksi data sensitif, `x-request-id`) |
| Test | Vitest (unit) + Supertest (e2e) |
| Otorisasi | RBAC berbasis permission: `superadmin` (konfigurasi sistem) dan `admin` (flow aplikasi), role kustom didukung |
| Keamanan lanjutan | MFA TOTP, audit trail tersegel (append-only), analitik API, detektor peringatan, antivirus ClamAV, CAPTCHA proof-of-work — lihat [docs/SECURITY-FEATURES.md](docs/SECURITY-FEATURES.md) |

## Mulai cepat

Prasyarat: Node.js ≥ 22.12 (disarankan 24 LTS, lihat `.nvmrc`) dan Docker.

```bash
cp .env.example .env          # lalu ganti semua nilai "change-me"
docker compose up -d          # PostgreSQL, Redis, MinIO
npm install
npm run migration:run         # buat tabel
npm run seed                  # buat akun pertama (SEED_ADMIN_*), ber-role `superadmin`
npm run start:dev             # http://localhost:4000/api
```

- Swagger UI: <http://localhost:4000/api/docs> (jika `SWAGGER_ENABLED=true` dan bukan production)
- Health check: `GET /api/health/live` dan `GET /api/health/ready`
- MinIO console: <http://localhost:9001>
- Antivirus (opsional di development): `docker compose --profile scan up -d clamav` lalu
  `MALWARE_SCAN_ENABLED=true` di `.env`. Di production scan **aktif otomatis**.

> Port bentrok dengan layanan lain? Ubah `DB_PORT`, `REDIS_PORT`, `STORAGE_PORT`,
> `MINIO_CONSOLE_PORT` (dan `STORAGE_ENDPOINT`) di `.env` — `docker-compose.yml` ikut menyesuaikan.

## Script penting

| Perintah | Fungsi |
| --- | --- |
| `npm run start:dev` | Jalankan API dengan hot reload |
| `npm run build` / `npm run start:prod` | Build & jalankan hasil build |
| `npm run check` | **Jalankan sebelum push**: format, lint, typecheck, dan test (sama dengan CI) |
| `npm run lint` / `npm run lint:fix` | ESLint strict + aturan keamanan (`--max-warnings=0`) / perbaiki otomatis |
| `npm run typecheck` | Cek tipe TypeScript |
| `npm run format` / `npm run format:check` | Merapikan kode (Prettier) / cek saja |
| `npm test` / `npm run test:cov` | Unit test (termasuk kontrak API & cek migration) / dengan coverage |
| `npm run test:e2e` | Test end-to-end (butuh `docker compose up -d`) |
| `npm run generate:module -- <nama>` | **Membuat modul baru** sesuai standar (lihat [docs/ADDING-A-MODULE.md](docs/ADDING-A-MODULE.md)) |
| `npm run generate:integration -- <nama> [--webhook]` | **Membuat integrasi pihak ketiga** (port/adapter, config, webhook) — lihat [docs/THIRD-PARTY-INTEGRATION.md](docs/THIRD-PARTY-INTEGRATION.md) |
| `npm run migration:generate -- <Nama>` | Membuat migration dari perubahan entity |
| `npm run migration:create -- <Nama>` | Membuat migration kosong untuk ditulis manual (mis. backfill data). Migration ini **menolak dijalankan** sampai `up()` dan `down()` diisi |
| `npm run migration:run` / `migration:revert` | Menjalankan / membatalkan migration |
| `npm run migration:check` | Menolak migration yang mematahkan versi yang sedang berjalan (DROP, RENAME, …) |
| `npm run api:contract` / `api:contract:update` | Cek breaking change API / perbarui `api-contract/openapi.json` |
| `npm run seed` | Membuat akun superadmin pertama |
| `npm run audit:deps` | Cek kerentanan dependency (HIGH/CRITICAL) |

## Editor: cek otomatis & format saat simpan

Buka folder `backend/` di VS Code, lalu pasang ekstensi yang disarankan (muncul otomatis, atau
`Ctrl+Shift+P` → *Extensions: Show Recommended Extensions*): **ESLint**, **Prettier**, **EditorConfig**,
**Vitest**. Pengaturan di `.vscode/settings.json` membuat:

- **Saat mengetik**: pelanggaran ESLint langsung digarisbawahi. Aturan yang dipakai: TypeScript
  `strictTypeChecked` (type-aware), `eslint-plugin-security`, larangan `eval`/`console`, promise yang
  tidak ditangani, dan `any` yang tidak aman. Error tipe TypeScript juga langsung tampil.
- **Saat simpan**: perbaikan otomatis ESLint (`source.fixAll.eslint`) lalu format Prettier
  (`.prettierrc`). Akhir baris LF dan newline di akhir file dirapikan.
- TypeScript memakai versi dari `node_modules` (sama dengan CI), dan import otomatis memakai akhiran `.js` (ESM).

Pelanggaran yang tidak bisa diperbaiki otomatis harus diperbaiki manual. CI menjalankan aturan yang
sama dengan `--max-warnings=0`, jadi kode yang lolos di editor juga lolos di CI. Sebelum push:
`npm run check`. Menonaktifkan aturan hanya boleh per baris dengan alasan:
`// eslint-disable-next-line <aturan> -- <alasan>`.

> Editor lain (WebStorm, Neovim): aktifkan ESLint (flat config `eslint.config.mjs`) dan Prettier
> *on save*. `.editorconfig` berlaku untuk semua editor.

## Coding manual lebih cepat

- **Tanpa mengetik perintah**: `Ctrl+Shift+P` → *Tasks: Run Task* → *Backend: buat modul CRUD baru*,
  *buat integrasi pihak ketiga*, *buat migration*, atau *cek semua*.
- **Snippet `be-`**: buat file dengan nama sesuai pola (mis. `dto/create-work-order.dto.ts`), lalu
  ketik `be-dto` + `Tab`. Nama class dan import diambil dari nama file. Di dalam class tersedia
  `be-get`/`be-post`, `be-prop-*`, `be-col-*`, `be-error`.
- **Import tanpa `../../`**: `#common/...`, `#config/...`, `#infrastructure/...`, `#modules/<nama>/...`,
  `#integrations/...`. Auto-import VS Code memilihnya otomatis, dan memindahkan file memperbarui
  import-nya.
- Explorer lebih ringkas: file test dan file konfigurasi terlipat di bawah file utamanya.

Panduan lengkap (peta folder, pola nama file, semua snippet, shortcut):
[docs/MANUAL-CODING.md](docs/MANUAL-CODING.md).

## Bekerja dengan AI assistant

[AGENTS.md](AGENTS.md) berisi aturan dasar repo ini untuk AI coding assistant: alur menambah
modul, struktur dan penamaan, aturan keamanan wajib, dan *definition of done*. Claude Code
membacanya lewat [CLAUDE.md](CLAUDE.md); Codex, Cursor, dan GitHub Copilot membaca `AGENTS.md`
langsung. Jika aturan dasar berubah, perbarui `AGENTS.md` bersama dokumen di `docs/`.

## Struktur folder

```text
src/
├── main.ts                  # entry point
├── app.module.ts            # root module + global guards (IP whitelist -> rate limit -> auth -> permission)
├── bootstrap/               # hardening HTTP (header keamanan, CSRF, CORS) & Swagger
├── config/                  # validasi env (zod) + konfigurasi bertipe
├── core/                    # pipe, filter, interceptor global, i18n, logger, throttler
├── common/                  # kode bersama: decorator, guard, DTO, exception, util keamanan, versioning
├── infrastructure/          # koneksi ke sistem luar: database, redis, storage, queue, http-client
├── integrations/            # PIHAK KETIGA — satu folder per integrasi (port + adapter + config)
│   ├── shared/              # config per integrasi, verifikasi webhook, endpoint status
│   ├── notification/        # contoh integrasi outbound (queue + webhook bertanda tangan)
│   └── index.ts             # registry integrasi (diisi otomatis oleh generator)
├── modules/                 # FITUR BISNIS — satu folder per modul
│   ├── auth/                # login, refresh, sesi, profil, lupa/reset password
│   ├── access-control/      # RBAC: katalog permission, role, guard, cache hak akses
│   ├── menus/               # menu publik & dashboard yang diatur admin
│   ├── ip-whitelist/        # allow-list IP API (master di .env + daftar di database)
│   ├── users/  files/  audit/  health/
│   └── index.ts             # registry modul (diisi otomatis oleh generator)
├── i18n/{id,en}/*.json      # terjemahan
├── scripts/                 # generator modul/integrasi & helper migration (tidak ikut di-build)
└── test/                    # test e2e + kontrak API (unit test berada di samping kodenya: *.spec.ts)
api-contract/openapi.json    # kontrak API yang berjalan di production (dicek setiap `npm test`)
.vscode/                     # cek otomatis & format saat simpan (lihat "Editor")
```

Penjelasan lengkap: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Menambah API baru

Ada dua situasi: membuat **resource baru** (CRUD lengkap) atau menambah **satu endpoint** di modul
yang sudah ada.

### A. Resource baru (CRUD lengkap) — pakai generator

```bash
npm run generate:module -- work-order                     # nama tunggal, kebab-case
npm run generate:module -- category --plural categories   # jika bentuk jamaknya tidak beraturan
```

Hasilnya endpoint `GET/POST/PATCH/DELETE /api/v1/work-orders`, sudah lengkap dengan validasi,
permission, audit log, pesan i18n, dan unit test:

```text
src/modules/work-orders/
├── work-orders.controller.ts    # endpoint HTTP — setiap route memakai @RequirePermissions
├── work-orders.service.ts       # aturan bisnis + audit log (tanpa HTTP, tanpa SQL)
├── work-orders.repository.ts    # akses database (query ber-parameter)
├── work-orders.permissions.ts   # work-orders.read / create / update / delete
├── work-orders.errors.ts        # error dengan kode unik + pesan i18n
├── work-orders.service.spec.ts  # unit test
├── entities/work-order.entity.ts
└── dto/                         # create, update, query (filter + paginasi), response
src/i18n/{id,en}/work-orders.json
```

Generator juga otomatis mendaftarkan modul, permission, label permission (id & en), dan aksi audit.

Langkah setelahnya:

1. Sesuaikan kolom di `entities/work-order.entity.ts` dan field di `dto/`.
2. Buat tabelnya: `npm run migration:generate -- CreateWorkOrdersTable` → **baca SQL-nya** →
   `npm run migration:run`.
3. Lengkapi pesan di `src/i18n/{id,en}/work-orders.json`.
4. `npm test`, lalu coba endpoint-nya di Swagger: <http://localhost:4000/api/docs>.
5. Login sebagai superadmin di frontend → halaman **Peran & Hak Akses** → centang `work-orders.*` untuk
   peran yang membutuhkan (tanpa deploy ulang).
6. Buat tampilannya di frontend: `npm run generate:feature -- work-orders`
   (lihat [README frontend](../frontend/README.md#memanggil-api-baru-dari-frontend)).

### B. Endpoint tambahan di modul yang sudah ada

Contoh: `POST /api/v1/work-orders/:id/approve`. Urutannya selalu
**permission → DTO → service → controller → i18n → test**.

**1. Permission** (hanya jika butuh hak akses baru) — `work-orders.permissions.ts`:

```ts
export const WorkOrderPermissions = {
  // ...yang sudah ada
  APPROVE: 'work-orders.approve',
} as const;
```

Tambahkan labelnya di `src/i18n/id/permissions.json` (dan `en`), di dalam
`"work-orders": { "actions": { ... } }` → `"approve": "Menyetujui work order"`.
Unit test `permission-catalog.spec.ts` gagal jika label ini lupa ditambahkan.

**2. DTO input** — `dto/approve-work-order.dto.ts`. Setiap field **wajib** punya decorator validasi:

```ts
export class ApproveWorkOrderDto {
  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @Transform(trim)
  @IsString(msg('isString'))
  @MaxLength(500, msg('maxLength'))
  note?: string;
}
```

**3. Aturan bisnis** — `work-orders.service.ts` (contoh ini menganggap entity punya kolom `status`
dan `approvalNote`):

```ts
async approve(
  id: string,
  dto: ApproveWorkOrderDto,
  actor: AuthenticatedUser,
  meta: RequestMeta,
): Promise<WorkOrder> {
  const entity = await this.getById(id); // 404 jika tidak ada
  entity.status = 'approved'; // isi field satu per satu (tanpa Object.assign = tanpa mass assignment)
  entity.approvalNote = dto.note ?? null;
  const saved = await this.repository.save(entity);
  await this.audit.record({
    action: AuditAction.WORK_ORDER_APPROVED, // tambahkan di src/modules/audit/audit-action.enum.ts
    actorId: actor.id,
    target: { type: 'work-order', id },
    meta,
  });
  return saved;
}
```

**4. Endpoint** — `work-orders.controller.ts`:

```ts
@Post(':id/approve')
@RequirePermissions(WorkOrderPermissions.APPROVE)
@ApiDataResponse(WorkOrderResponseDto)
async approve(
  @Param('id', ParseUUIDPipe) id: string,
  @Body() dto: ApproveWorkOrderDto,
  @CurrentUser() actor: AuthenticatedUser,
  @ReqMeta() meta: RequestMeta,
): Promise<WorkOrderResponseDto> {
  return WorkOrderResponseDto.fromEntity(
    await this.workOrdersService.approve(id, dto, actor, meta),
  );
}
```

**5. Error baru** (jika perlu) — tambahkan di `work-orders.errors.ts`, pesannya di
`src/i18n/{id,en}/work-orders.json`:

```ts
alreadyApproved: () =>
  new AppException({
    code: 'WORK_ORDER_ALREADY_APPROVED',
    status: HttpStatus.CONFLICT,
    messageKey: 'work-orders.errors.alreadyApproved',
  }),
```

**6. Test** — tambahkan kasus di `work-orders.service.spec.ts`, lalu `npm test` dan cek di Swagger.

### Checklist setiap endpoint baru

- [ ] Punya kebijakan akses: `@RequirePermissions(...)`, `@RequireAnyPermission(...)`,
      `@Authenticated()`, atau `@Public()` + komentar alasannya. Endpoint tanpa decorator **otomatis ditolak (403)**.
- [ ] Cek **permission**, bukan nama peran (`role === 'admin'`) — peran bisa diubah superadmin kapan saja.
- [ ] Semua input lewat DTO bervalidasi; ID di path memakai `ParseUUIDPipe`.
- [ ] Respons lewat Response DTO (`fromEntity`) — jangan mengembalikan entity mentah.
- [ ] Query database ber-parameter (`:nama`), tidak pernah merangkai string SQL.
- [ ] Aksi yang mengubah data dicatat di audit log.
- [ ] Error memakai `AppException` dengan kode unik + pesan i18n (id & en).
- [ ] Jika user hanya boleh mengakses datanya sendiri, cek kepemilikan data di service.
- [ ] Tidak mengubah perilaku endpoint yang sudah ada secara breaking. Jika perlu, buat versi baru
      (lihat bagian berikut) dan jalankan `npm run api:contract:update`.

Detail lengkap (manual, field baru, komunikasi antar-modul): [docs/ADDING-A-MODULE.md](docs/ADDING-A-MODULE.md).

## Versioning API & perubahan kolom

Agar deployment baru tidak membuat production gagal:

- **Perubahan aman** (endpoint baru, field opsional baru, field response baru) cukup di `/api/v1`.
- **Breaking change** (field dihapus/di-rename, tipe berubah, input wajib baru) → buat handler baru
  dengan `@Version(ApiVersion.V2)`. Handler v1 tetap jalan, diberi `@Deprecated({ since, sunset, successor })`,
  sehingga setiap respons v1 membawa header `Deprecation`, `Sunset`, dan `Link`.
- **`npm test` gagal** jika ada breaking change dibanding `api-contract/openapi.json`, atau jika migration
  berisi `DROP`, `RENAME`, `ALTER … TYPE`, `SET NOT NULL`, atau kolom `NOT NULL` tanpa `DEFAULT`.
  Ubah kolom dengan pola **expand → migrate → contract** (tambah kolom baru, isi, pindah, hapus yang
  lama di rilis berikutnya).
- Urutan deploy: **migration → backend → frontend**.

Panduan lengkap dan contoh: [docs/API-VERSIONING.md](docs/API-VERSIONING.md).

## IP whitelist API

Hanya IP yang terdaftar yang boleh memakai API (dicek sebelum rate limit dan login):

- **Master** di `.env`: `IP_WHITELIST_MASTER=10.20.0.0/16,203.0.113.10`. Selalu diizinkan, tidak bisa
  diubah dari aplikasi. Isi dengan IP server frontend (BFF) dan jaringan admin. Wajib di production.
  Default di development: `127.0.0.1,::1`.
- **Database**: tambahan di atas master, dikelola di halaman **Administrasi → IP Whitelist**
  (permission `ip-whitelist.read` / `ip-whitelist.manage`). Berlaku di semua instance dalam ±2 detik,
  bisa diberi tanggal kedaluwarsa, ada perlindungan agar admin tidak memblokir IP-nya sendiri.
- `CORS_ORIGINS` di `.env` adalah daftar master origin frontend (juga tidak bisa diubah dari aplikasi).

Cara kerja, syarat deploy (reverse proxy di depan Next.js), dan troubleshooting:
[docs/IP-WHITELIST.md](docs/IP-WHITELIST.md).

## Format respons API

Semua endpoint mengembalikan format yang sama, sehingga frontend cukup punya satu cara menangani respons:

```jsonc
// Sukses
{ "success": true, "data": { ... }, "requestId": "..." }
// Sukses (list)
{ "success": true, "data": [ ... ], "meta": { "page": 1, "limit": 20, "total": 42, "totalPages": 3 }, "requestId": "..." }
// Gagal — message sudah diterjemahkan sesuai bahasa request
{ "success": false, "error": { "code": "AUTH_INVALID_CREDENTIALS", "message": "Email atau kata sandi salah." },
  "requestId": "...", "timestamp": "...", "path": "/api/v1/auth/login" }
```

Bahasa dipilih dari `?lang=en`, header `x-lang`, lalu `Accept-Language` (default `DEFAULT_LANGUAGE`).

## Endpoint utama

| Endpoint | Akses | Fungsi |
| --- | --- | --- |
| `POST /auth/login` · `/auth/refresh` · `/auth/logout` | publik / sesi | login (cookie HttpOnly), rotasi token, logout |
| `GET /auth/me` · `PATCH /auth/me` | login | profil + daftar permission user; ubah nama/bahasa |
| `POST /auth/change-password` | login | ganti password (semua sesi lain dicabut) |
| `GET /auth/sessions` · `DELETE /auth/sessions/:id` · `POST /auth/logout-all` | login | kelola sesi aktif |
| `POST /auth/forgot-password` · `POST /auth/reset-password` | publik | lupa password (selalu 202) & reset dengan token |
| `GET /captcha` | publik | soal CAPTCHA proof-of-work; solusinya dikirim di header `X-Captcha` ke login & lupa password |
| `POST /auth/login/mfa` · `GET /auth/mfa` · `POST /auth/mfa/{setup,enable,disable,recovery-codes}` | publik / login | langkah kedua login, kelola MFA (TOTP) sendiri |
| `POST /users/:id/mfa/reset` | `users.update` | reset MFA user yang kehilangan perangkat |
| `GET /audit-logs` · `/audit-logs/export` · `/audit-logs/integrity` | `audit.read` | audit trail, ekspor CSV, cek integritas rantai HMAC |
| `GET /analytics/api-traffic` | `analytics.read` | statistik pemakaian API |
| `GET /security-alerts` · `/security-alerts/summary` · `PATCH /security-alerts/:id` | `security-alerts.read` / `.manage` | peringatan keamanan & penanganannya |
| `GET /menus/public` | publik | menu website publik |
| `GET /menus/navigation` | login | menu dashboard yang sudah difilter sesuai role & permission user |
| `GET/POST/PATCH/DELETE /menus` | `menus.read` / `menus.manage` | kelola menu |
| `GET/POST/PATCH/DELETE /roles` · `GET /permissions` | `roles.read` / `roles.manage` | kelola role & permission-nya |
| `GET /roles/options` · `GET /roles/assignable` | `roles.read`/`menus.manage` · `users.create`/`users.update` | pilihan role untuk form menu / form user |
| `GET/POST/PATCH/DELETE /users` | `users.*` | kelola user & role-nya |
| `GET /ip-whitelist/current` · `GET/POST/PATCH/DELETE /ip-whitelist` | `ip-whitelist.read` / `ip-whitelist.manage` | IP Anda & sumber izinnya; kelola daftar IP yang diizinkan |

Semua path diawali `/api/v1`. Detail request/response ada di Swagger.

## Dokumentasi

- [ARCHITECTURE.md](docs/ARCHITECTURE.md): arsitektur, alur request, konvensi
- [SECURE-CODING.md](docs/SECURE-CODING.md): **standar secure coding**, pemetaan OWASP Top 10, checklist review
- [SECURITY-FEATURES.md](docs/SECURITY-FEATURES.md): MFA, audit trail, analitik API, detektor peringatan, antivirus, CAPTCHA — cara kerja, konfigurasi, checklist go-live
- [SECURITY-COMPLIANCE.md](docs/SECURITY-COMPLIANCE.md): pemetaan ISO 27001:2022, OWASP Top 10:2025, OWASP API Top 10, CWE Top 25, proses CVE, dan gap
- [API-VERSIONING.md](docs/API-VERSIONING.md): versioning API, perubahan kolom tanpa downtime, urutan deploy
- [IP-WHITELIST.md](docs/IP-WHITELIST.md): allow-list IP API (master `.env` + database)
- [ADDING-A-MODULE.md](docs/ADDING-A-MODULE.md): cara menambah modul/fitur
- [MANUAL-CODING.md](docs/MANUAL-CODING.md): **coding manual cepat** — peta folder, pola nama file, snippet `be-`, alias import `#…`, shortcut VS Code
- [THIRD-PARTY-INTEGRATION.md](docs/THIRD-PARTY-INTEGRATION.md): cara menambah integrasi pihak ketiga

## Deploy

```bash
docker build -t secure-backend .
docker compose --profile app up -d    # contoh menjalankan image bersama infrastruktur
```

Wajib di production (aplikasi **menolak start** jika dilanggar):

- `NODE_ENV=production`, `COOKIE_SECURE=true`, `REDIS_PASSWORD` diisi
- semua secret unik dari secret manager — nilai contoh seperti `change-me` atau `minioadmin` ditolak
- `OUTBOUND_ALLOWED_HOSTS` diisi sebelum integrasi apa pun memanggil pihak ketiga (dan hanya HTTPS)
- `IP_WHITELIST_MASTER` diisi (IP server frontend/BFF + jaringan admin) selama `IP_WHITELIST_ENABLED=true`
- `MFA_ENCRYPTION_KEY` dan `AUDIT_INTEGRITY_KEY` diisi, unik, dan berbeda dari secret JWT — isi **sebelum**
  dipakai dan jangan diganti (MFA terdaftar / segel audit lama tidak bisa diverifikasi lagi)
- `DB_SSL=true` (sertifikat selalu diverifikasi; CA privat lewat `NODE_EXTRA_CA_CERTS`), kecuali database
  di loopback/unix socket

Scan antivirus aktif otomatis di production dan bersifat *fail closed*: jalankan ClamAV di jaringan
internal (`CLAMAV_HOST`/`CLAMAV_PORT`), kalau tidak semua upload ditolak 503. Role `superadmin` dan `admin`
wajib MFA: setelah deploy pertama, setiap akun tersebut harus mendaftarkan authenticator sebelum bisa memakai
fitur apa pun.

Juga wajib: `APP_TRUST_PROXY` diisi alamat **pemanggil langsung API** — biasanya BFF frontend (Next.js)
yang meneruskan satu IP klien yang sudah disaring. Jika salah, semua user terlihat berasal dari satu IP
(rate limit dan audit log menjadi tidak akurat). API sebaiknya tidak dapat diakses langsung dari internet.

Disarankan: `DB_MIGRATIONS_RUN=false` + migration sebagai langkah pipeline, dengan urutan
**migration → backend → frontend** ([API-VERSIONING.md](docs/API-VERSIONING.md#6-urutan-deploy-production)),
serta checklist go-live di [docs/SECURITY-FEATURES.md](docs/SECURITY-FEATURES.md#8-checklist-go-live).

`CORS_ORIGINS` **wajib** berisi origin publik frontend (mis. `https://app.waskita.co.id`). Nilai ini juga
dipakai sebagai *trusted origin* proteksi CSRF: request yang mengubah data dari origin lain ditolak (403).
Menjalankan migration di production (langkah pipeline sebelum versi baru dijalankan):

```bash
docker run --rm --env-file prod.env secure-backend \
  node node_modules/typeorm/cli.js -d dist/infrastructure/database/data-source.js migration:run
```
