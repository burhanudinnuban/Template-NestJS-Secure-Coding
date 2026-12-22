# Arsitektur Backend

## 1. Prinsip

1. **Secure by default**: setiap route wajib menyatakan kebijakan aksesnya (`@RequirePermissions`, `@Authenticated`, `@Public`); route tanpa kebijakan ditolak.
2. **Modular**: satu fitur = satu folder di `src/modules/`. Modul tidak saling memanggil "ke dalam"; komunikasi lewat service yang di-export atau **domain event**.
3. **Lapisan tipis dan jelas**: Controller → Service → Repository. Tiap lapisan punya satu tanggung jawab.
4. **Ketergantungan ke abstraksi**: kode bisnis bergantung pada *port* (`StorageService`, `NotificationChannel`), bukan SDK vendor. Ganti vendor cukup dengan menulis adapter baru.
5. **Fail fast**: konfigurasi divalidasi saat start; aplikasi menolak jalan dengan konfigurasi tidak aman.

## 2. Lapisan

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ HTTP request                                                             │
│  ↓ security headers · CSRF (Fetch Metadata) · CORS · body limit          │  bootstrap/setup-app.ts
│  ↓ logger (request id)                                                   │  infrastructure/logger
│  ↓ routing /api/v{N} (URI versioning) · DeprecationInterceptor           │  bootstrap/setup-app.ts
│  ↓ IpWhitelistGuard → ThrottlerGuard → JwtAuthGuard → PermissionsGuard   │  app.module.ts (urutan penting)
│  ↓ ValidationPipe (DTO whitelist)                                        │  core/core.module.ts
│  ↓ Controller   — terima input, panggil service, map output ke DTO       │  modules/*/x.controller.ts
│  ↓ Service      — aturan bisnis, otorisasi level objek, audit, event     │  modules/*/x.service.ts
│  ↓ Repository  — semua query database (parameterized)                    │  modules/*/x.repository.ts
│  ↑ TransformResponseInterceptor → { success, data, meta, requestId }     │
│  ↑ AllExceptionsFilter / ValidationExceptionFilter → { success:false,… } │
└──────────────────────────────────────────────────────────────────────────┘
```

| Lapisan | Boleh | Tidak boleh |
| --- | --- | --- |
| Controller | validasi via DTO, `@RequirePermissions`, panggil service, map ke response DTO | query DB, logika bisnis, mengembalikan entity |
| Service | aturan bisnis, cek kepemilikan data (IDOR), audit log, emit event | tahu soal HTTP (`req`, `res`), menulis SQL |
| Repository | query TypeORM/QueryBuilder dengan parameter | aturan bisnis, melempar error HTTP |
| Infrastructure | koneksi ke sistem luar lewat port/adapter | dipanggil langsung dengan SDK vendor dari modul |

## 3. Anatomi modul

```text
modules/users/
├── users.module.ts          # wiring: TypeOrmModule.forFeature, controller, provider
├── users.controller.ts      # endpoint HTTP (tipis)
├── users.service.ts         # logika bisnis
├── users.repository.ts      # akses database
├── users.errors.ts          # semua error bisnis modul (kode + kunci i18n)
├── users.constants.ts       # konstanta modul
├── entities/user.entity.ts  # tabel
├── dto/                     # input (Create/Update/Query) & output (Response) DTO
├── events/                  # domain event yang dipancarkan modul
└── users.service.spec.ts    # unit test
```

Modul baru dibuat dengan `npm run generate:module -- <nama>`; lihat [ADDING-A-MODULE.md](ADDING-A-MODULE.md).

## 4. Komunikasi antar modul

- **Panggilan langsung**: modul meng-export service (`exports: [UsersService]`) dan modul lain meng-import modulnya. Pakai ini jika butuh hasil sinkron (contoh: `AuthModule` memakai `UsersService`).
- **Domain event** (`@nestjs/event-emitter`): pakai ini untuk efek samping, supaya modul pemancar tidak perlu tahu siapa pendengarnya. Contoh:
  - `users` memancarkan `user.created` → integrasi `notification` mengirim email sambutan.
  - `users` memancarkan `user.access-changed` → `auth` mencabut semua sesi user tersebut.
- **Queue** (BullMQ): pakai ini untuk pekerjaan lambat atau tidak andal (pihak ketiga, laporan), karena ada retry dan request HTTP tidak tertahan.

## 5. Autentikasi & sesi

```text
Login ──► access token (JWT 15 menit) + refresh token (JWT, rotasi) di cookie HttpOnly
            │                           │
            │ sid (session id)          │ sid + jti
            ▼                           ▼
       Redis: auth:session:<sid> = { userId, refreshJti, ... }   (TTL = umur sesi absolut)
```

- Setiap request: JWT diverifikasi (algoritma, issuer, audience dikunci) **dan** sesi di Redis dicek, sehingga logout, ganti password, dan nonaktifkan user berlaku seketika.
- Refresh: `jti` lama ditukar atomik (Lua *compare-and-set*). Jika token lama dipakai lagi (indikasi dicuri), **semua sesi user dicabut**.
- Brute force: lockout per akun (Redis) dan rate limit per IP (`@Throttle`). Setiap percobaan dihitung **atomik sebelum** password dicek, sehingga request paralel tidak menambah jatah tebakan.
- Pencabutan semua sesi (ganti password, nonaktif, reuse token) atomik (Lua) dan menaikkan "epoch" user; login yang sedang berjalan saat itu otomatis dibatalkan.
- Cookie: `access_token` (Path `/`), `refresh_token` (Path `/api/v1/auth`, SameSite Strict), `has_session` (penanda untuk redirect di frontend, tidak memberi akses apa pun). Di HTTPS namanya diberi prefix `__Host-` / `__Secure-` yang dipaksakan browser, sehingga subdomain lain tidak bisa menanam/menimpa cookie sesi.
- Frontend menyerialkan refresh antar-tab (Web Locks), sehingga dua tab tidak mengirim refresh token yang sama (yang akan dianggap pencurian token).
- Klien non-browser bisa memakai header `Authorization: Bearer <access_token>`.
- Lupa password: `POST /auth/forgot-password` selalu menjawab 202 (tidak membocorkan email terdaftar), maks. 3 email per alamat per jam. Token acak 256-bit, di Redis hanya disimpan hash SHA-256-nya, berlaku 30 menit dan sekali pakai. Reset berhasil → semua sesi dicabut. Token dikirim di *fragment* URL (`#token=`) agar tidak terkirim ke server/log/Referer.
- Sesi aktif: `GET /auth/sessions`, `DELETE /auth/sessions/:id`, `POST /auth/logout-all`.

## 5a. Otorisasi (RBAC) & menu dinamis

```text
  KODE (per modul)              DATABASE (diatur admin)          PER REQUEST
  users.permissions.ts ──┐      roles ─┬─ permissions[]          JwtAuthGuard
  files.permissions.ts ──┼─►    user_roles (N:N)                  └► AccessControlService
  ... permission-catalog ┘      menus ── menu_roles (N:N)             .getUserAccess(userId)
                                                                       (cache Redis, versi global)
                                                                  PermissionsGuard
                                                                   └► cocokkan dengan @RequirePermissions
```

- **Permission** didefinisikan di kode (karena kode yang memeriksanya) dan dikumpulkan di `permission-catalog.ts`. Tidak ada yang bisa membuat permission baru dari aplikasi, hanya membagikannya ke role.
- **Role** disimpan di database. Tiga role sistem (tidak bisa dihapus, lihat `system-roles.ts`):

  | Role | Tugas | Permission | MFA |
  | --- | --- | --- | --- |
  | `superadmin` | **Konfigurasi sistem**: peran & hak akses, IP whitelist API, status integrasi — plus semua yang bisa dilakukan admin | **Semua**, termasuk permission modul baru; terkunci | wajib, tidak bisa dimatikan |
  | `admin` | **Flow aplikasi**: pengguna, menu, file | default `users.*`, `menus.*`, `files.*`; bisa diubah superadmin | wajib (bisa diubah superadmin) |
  | `user` | Role default user baru | `files.read`, `files.write`; bisa diubah | tidak |

  Superadmin bebas membuat role kustom, misalnya `site-manager` atau `auditor`.
- **Permission khusus superadmin** (`SUPERADMIN_ONLY_PERMISSIONS` di `permission-catalog.ts`): `roles.read`, `roles.manage`, `ip-whitelist.read`, `ip-whitelist.manage`, `integrations.read`. Permission ini mengubah cara sistem dikonfigurasi, jadi **tidak bisa diberikan ke role lain** — bahkan oleh superadmin (`ROLE_PERMISSION_RESERVED`, 422) — dan diabaikan bila tetap tersimpan di role lain (misalnya diubah langsung di database). Akibatnya halaman **Peran & Hak Akses** dan **IP Whitelist** hanya bisa dibuka superadmin. Permission pemantauan (`audit.read`, `analytics.read`, `security-alerts.*`) tidak termasuk: tidak ada di default admin, tetapi superadmin bisa memberikannya, misalnya ke role `auditor` (pemisahan tugas). Endpoint baru yang mengubah konfigurasi sistem/keamanan/database/API → tambahkan permission-nya ke daftar ini.
- Role `superadmin` dikenali dari kode **dan** `is_system = true`, jadi role kustom tidak bisa menjadi superadmin hanya karena kodenya.
- User bisa punya beberapa role; hak aksesnya adalah gabungan permission semua role.
- Role & permission **tidak** disimpan di JWT. Akses dihitung per request dan di-cache di Redis; setiap perubahan role/penugasan menaikkan versi cache global, sehingga perubahan berlaku pada request berikutnya tanpa login ulang.
- **Pembatasan hak (anti privilege escalation)**: siapa pun hanya bisa memberi, mengubah, atau menghapus role/user yang hak aksesnya ⊆ hak aksesnya sendiri (`assertWithinOwnPrivileges`). Contoh: role "HR" yang boleh mengelola user tidak bisa membuat admin, dan admin tidak bisa membuat, mengubah, menonaktifkan, menghapus, atau me-reset MFA superadmin. User juga tidak bisa mengubah role/status dirinya sendiri, sehingga superadmin terakhir tidak bisa hilang.
- Role sistem tidak bisa dihapus; role yang masih dipakai user tidak bisa dihapus (409).
- **Menu** ada dua area: `public` (website sebelum login, `GET /menus/public`) dan `dashboard` (`GET /menus/navigation`). Menu dashboard tampil jika `(terlihat semua user ATAU user punya salah satu role menu) DAN (user punya permission wajib menu, jika diisi)`. Maksimal 2 level; grup tanpa anak yang terlihat disembunyikan.
- Menu hanya mengatur **tampilan** navigasi. Keamanan sebenarnya tetap di `@RequirePermissions` backend — menyembunyikan menu bukan kontrol akses.
- Path menu dibatasi ke path internal kebab-case atau URL `https://` tanpa kredensial (anti stored XSS/phishing), ikon dari daftar tetap.

## 6. Keputusan teknis (ADR singkat)

| Keputusan | Alasan |
| --- | --- |
| NestJS 12 ESM (import berakhiran `.js`) + alias `#common/…`, `#modules/…` lewat field `imports` di `package.json` | Standar resmi Nest 12; alias memakai fitur bawaan Node.js (subpath imports), jadi tanpa plugin build dan tetap jalan di `dist/` |
| Proteksi CSRF & security header bawaan Nest 12 (`enableCsrfProtection`, `useSecurityHeaders`) | Dipelihara framework; CSRF berbasis Fetch Metadata tidak butuh token di frontend |
| AWS SDK v3 untuk MinIO (bukan paket `minio`) | `minio@8` membawa dependency rentan (npm audit HIGH); SDK S3 terpelihara dan portabel ke storage S3-compatible mana pun |
| `nestjs-i18n`, `@nestjs/terminus`, dll. (bukan paket first-party Nest yang masih 0.x) | Paket first-party `@nestjs/i18n`, `@nestjs/storage`, dll. baru rilis dan masih versi 0.0.x; dievaluasi ulang setelah mencapai v1 |
| TypeORM + migration eksplisit (`MIGRATIONS` array) | Migration dimuat sama persis di app, CLI, dan test; `synchronize` dimatikan permanen |
| `gen_random_uuid()` (pgcrypto mode) | Bawaan PostgreSQL 13+, tidak perlu hak superuser untuk membuat extension |
| Rate-limit storage di Redis (implementasi sendiri, ±40 baris) | Konsisten di banyak instance; library pihak ketiga belum mendukung Nest 12 |
| Config per integrasi (`defineIntegrationConfig`) | Menambah integrasi tidak menyentuh file konfigurasi pusat; tiap integrasi tetap divalidasi saat start |
| Port & adapter + driver `mock`/`http` untuk integrasi | Vendor bisa diganti tanpa mengubah kode bisnis; development/test tidak bergantung pada sistem vendor |
| Folder `scripts/` dan `test/` berada di `src/` | Semua kode proyek di satu tempat; `tsconfig.build.json` mengecualikannya dari hasil build |
| IP whitelist di application layer, guard global **pertama**; master di `.env`, tambahan di database dengan snapshot in-memory | IP tak dikenal ditolak sebelum menyentuh rate limiter/login; tanpa query DB per request; admin tidak bisa terkunci ([IP-WHITELIST.md](IP-WHITELIST.md)) |
| URI versioning per endpoint + kontrak OpenAPI di-commit + cek migration | Breaking change terdeteksi di `npm test`, bukan di production ([API-VERSIONING.md](API-VERSIONING.md)) |

## 7. Konvensi kode

- Nama file `kebab-case`, class `PascalCase`, variabel/fungsi `camelCase`, konstanta `UPPER_SNAKE_CASE`.
- Satu class per file. Import berakhiran `.js`: relatif di dalam modul yang sama, alias `#…` ke luar modul (ESLint menolak `../../`; lihat [MANUAL-CODING.md](MANUAL-CODING.md#5-import-pakai-alias-bukan-)).
- Tipe yang hanya dipakai sebagai tipe di-import dengan `import type` (ESLint akan mengingatkan).
- Error bisnis selalu `throw XxxErrors.something()` dari file `<modul>.errors.ts`; jangan `throw new Error('...')` ke klien.
- Semua teks yang tampil ke user lewat i18n (`src/i18n/<lang>/<namespace>.json`), dengan kunci yang sama di setiap bahasa.
- Komentar menjelaskan **mengapa**, bukan **apa**.
