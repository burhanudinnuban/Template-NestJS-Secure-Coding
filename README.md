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
| Otorisasi | RBAC berbasis permission: role & menu diatur admin dari aplikasi, role kustom didukung |

## Mulai cepat

Prasyarat: Node.js ≥ 22.12 (disarankan 24 LTS, lihat `.nvmrc`) dan Docker.

```bash
cp .env.example .env          # lalu ganti semua nilai "change-me"
docker compose up -d          # PostgreSQL, Redis, MinIO
npm install
npm run migration:run         # buat tabel
npm run seed                  # buat akun admin pertama (SEED_ADMIN_*), ber-role `admin`
npm run start:dev             # http://localhost:4000/api
```

- Swagger UI: <http://localhost:4000/api/docs> (jika `SWAGGER_ENABLED=true` dan bukan production)
- Health check: `GET /api/health/live` dan `GET /api/health/ready`
- MinIO console: <http://localhost:9001>

> Port bentrok dengan layanan lain? Ubah `DB_PORT`, `REDIS_PORT`, `STORAGE_PORT`,
> `MINIO_CONSOLE_PORT` (dan `STORAGE_ENDPOINT`) di `.env` — `docker-compose.yml` ikut menyesuaikan.

## Script penting

| Perintah | Fungsi |
| --- | --- |
| `npm run start:dev` | Jalankan API dengan hot reload |
| `npm run build` / `npm run start:prod` | Build & jalankan hasil build |
| `npm run lint` / `npm run typecheck` | ESLint (termasuk aturan keamanan) / cek tipe |
| `npm test` / `npm run test:cov` | Unit test / dengan coverage |
| `npm run test:e2e` | Test end-to-end (butuh `docker compose up -d`) |
| `npm run generate:module -- <nama>` | **Membuat modul baru** sesuai standar (lihat [docs/ADDING-A-MODULE.md](docs/ADDING-A-MODULE.md)) |
| `npm run generate:integration -- <nama> [--webhook]` | **Membuat integrasi pihak ketiga** (port/adapter, config, webhook) — lihat [docs/THIRD-PARTY-INTEGRATION.md](docs/THIRD-PARTY-INTEGRATION.md) |
| `npm run migration:generate -- <Nama>` | Membuat migration dari perubahan entity |
| `npm run migration:run` / `migration:revert` | Menjalankan / membatalkan migration |
| `npm run seed` | Membuat admin pertama |
| `npm run audit:deps` | Cek kerentanan dependency (HIGH/CRITICAL) |

## Struktur folder

```text
src/
├── main.ts                  # entry point
├── app.module.ts            # root module + global guards (rate limit -> auth -> permission)
├── bootstrap/               # hardening HTTP (header keamanan, CSRF, CORS) & Swagger
├── config/                  # validasi env (zod) + konfigurasi bertipe
├── core/                    # pipe, filter, interceptor global, i18n, logger, throttler
├── common/                  # kode bersama: decorator, guard, DTO, exception, util keamanan
├── infrastructure/          # koneksi ke sistem luar: database, redis, storage, queue, http-client
├── integrations/            # PIHAK KETIGA — satu folder per integrasi (port + adapter + config)
│   ├── shared/              # config per integrasi, verifikasi webhook, endpoint status
│   ├── notification/        # contoh integrasi outbound (queue + webhook bertanda tangan)
│   └── index.ts             # registry integrasi (diisi otomatis oleh generator)
├── modules/                 # FITUR BISNIS — satu folder per modul
│   ├── auth/                # login, refresh, sesi, profil, lupa/reset password
│   ├── access-control/      # RBAC: katalog permission, role, guard, cache hak akses
│   ├── menus/               # menu publik & dashboard yang diatur admin
│   ├── users/  files/  audit/  health/
│   └── index.ts             # registry modul (diisi otomatis oleh generator)
├── i18n/{id,en}/*.json      # terjemahan
├── scripts/                 # generator modul/integrasi & helper migration (tidak ikut di-build)
└── test/                    # test end-to-end (unit test berada di samping kodenya: *.spec.ts)
```

Penjelasan lengkap: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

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
| `GET /menus/public` | publik | menu website publik |
| `GET /menus/navigation` | login | menu dashboard yang sudah difilter sesuai role & permission user |
| `GET/POST/PATCH/DELETE /menus` | `menus.read` / `menus.manage` | kelola menu |
| `GET/POST/PATCH/DELETE /roles` · `GET /permissions` | `roles.read` / `roles.manage` | kelola role & permission-nya |
| `GET /roles/options` · `GET /roles/assignable` | `roles.read`/`menus.manage` · `users.create`/`users.update` | pilihan role untuk form menu / form user |
| `GET/POST/PATCH/DELETE /users` | `users.*` | kelola user & role-nya |

Semua path diawali `/api/v1`. Detail request/response ada di Swagger.

## Dokumentasi

- [ARCHITECTURE.md](docs/ARCHITECTURE.md): arsitektur, alur request, konvensi
- [SECURE-CODING.md](docs/SECURE-CODING.md): **standar secure coding**, pemetaan OWASP Top 10, checklist review
- [ADDING-A-MODULE.md](docs/ADDING-A-MODULE.md): cara menambah modul/fitur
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

Juga wajib: `APP_TRUST_PROXY` diisi alamat **pemanggil langsung API** — biasanya BFF frontend (Next.js)
yang meneruskan satu IP klien yang sudah disaring. Jika salah, semua user terlihat berasal dari satu IP
(rate limit dan audit log menjadi tidak akurat). API sebaiknya tidak dapat diakses langsung dari internet.

Disarankan: `DB_MIGRATIONS_RUN=false` + migration sebagai langkah pipeline.

`CORS_ORIGINS` **wajib** berisi origin publik frontend (mis. `https://app.waskita.co.id`). Nilai ini juga
dipakai sebagai *trusted origin* proteksi CSRF: request yang mengubah data dari origin lain ditolak (403).
Menjalankan migration di production (langkah pipeline sebelum versi baru dijalankan):

```bash
docker run --rm --env-file prod.env secure-backend \
  node node_modules/typeorm/cli.js -d dist/infrastructure/database/data-source.js migration:run
```
