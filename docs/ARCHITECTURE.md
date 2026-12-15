# Arsitektur Backend

## 1. Prinsip

1. **Secure by default**: semua route wajib login, kecuali yang ditandai `@Public()` secara eksplisit.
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
│  ↓ ThrottlerGuard → JwtAuthGuard → RolesGuard                            │  app.module.ts (urutan penting)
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
| Controller | validasi via DTO, `@Roles`, panggil service, map ke response DTO | query DB, logika bisnis, mengembalikan entity |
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

## 6. Keputusan teknis (ADR singkat)

| Keputusan | Alasan |
| --- | --- |
| NestJS 12 ESM, import relatif berakhiran `.js` | Standar resmi Nest 12; tanpa path alias = tanpa "magic" build |
| Proteksi CSRF & security header bawaan Nest 12 (`enableCsrfProtection`, `useSecurityHeaders`) | Dipelihara framework; CSRF berbasis Fetch Metadata tidak butuh token di frontend |
| AWS SDK v3 untuk MinIO (bukan paket `minio`) | `minio@8` membawa dependency rentan (npm audit HIGH); SDK S3 terpelihara dan portabel ke storage S3-compatible mana pun |
| `nestjs-i18n`, `@nestjs/terminus`, dll. (bukan paket first-party Nest yang masih 0.x) | Paket first-party `@nestjs/i18n`, `@nestjs/storage`, dll. baru rilis dan masih versi 0.0.x; dievaluasi ulang setelah mencapai v1 |
| TypeORM + migration eksplisit (`MIGRATIONS` array) | Migration dimuat sama persis di app, CLI, dan test; `synchronize` dimatikan permanen |
| `gen_random_uuid()` (pgcrypto mode) | Bawaan PostgreSQL 13+, tidak perlu hak superuser untuk membuat extension |
| Rate-limit storage di Redis (implementasi sendiri, ±40 baris) | Konsisten di banyak instance; library pihak ketiga belum mendukung Nest 12 |
| Config per integrasi (`defineIntegrationConfig`) | Menambah integrasi tidak menyentuh file konfigurasi pusat; tiap integrasi tetap divalidasi saat start |
| Port & adapter + driver `mock`/`http` untuk integrasi | Vendor bisa diganti tanpa mengubah kode bisnis; development/test tidak bergantung pada sistem vendor |
| Folder `scripts/` dan `test/` berada di `src/` | Semua kode proyek di satu tempat; `tsconfig.build.json` mengecualikannya dari hasil build |

## 7. Konvensi kode

- Nama file `kebab-case`, class `PascalCase`, variabel/fungsi `camelCase`, konstanta `UPPER_SNAKE_CASE`.
- Satu class per file. Import relatif dengan akhiran `.js`.
- Tipe yang hanya dipakai sebagai tipe di-import dengan `import type` (ESLint akan mengingatkan).
- Error bisnis selalu `throw XxxErrors.something()` dari file `<modul>.errors.ts`; jangan `throw new Error('...')` ke klien.
- Semua teks yang tampil ke user lewat i18n (`src/i18n/<lang>/<namespace>.json`), dengan kunci yang sama di setiap bahasa.
- Komentar menjelaskan **mengapa**, bukan **apa**.
