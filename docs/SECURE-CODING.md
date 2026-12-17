# Standar Secure Coding — Backend

Dokumen ini adalah **aturan wajib** untuk semua kode backend yang dibangun dari template ini.
Kolom "Implementasi" menunjukkan di mana aturan sudah diterapkan, jadi developer baru bisa
melihat contoh nyatanya.

## 1. Pemetaan OWASP Top 10

Penomoran di bawah memakai edisi 2021. Pemetaan ke OWASP Top 10:2025, OWASP API Security Top 10,
CWE Top 25, dan ISO 27001 ada di [SECURITY-COMPLIANCE.md](SECURITY-COMPLIANCE.md).

| OWASP | Kontrol | Implementasi |
| --- | --- | --- |
| **A01 Broken Access Control** | Deny by default: route tanpa kebijakan akses ditolak 403 | `PermissionsGuard` global |
| | Hanya IP terdaftar yang boleh memakai API (master di `.env` + database), fail closed | `IpWhitelistGuard` (guard global pertama), [IP-WHITELIST.md](IP-WHITELIST.md) |
| | RBAC berbasis permission (role diatur admin, permission didefinisikan di kode) | `@RequirePermissions(...)`, `AccessControlService` |
| | Anti privilege escalation: hanya bisa memberi/mengelola hak ⊆ hak sendiri | `assertWithinOwnPrivileges()` di `RolesService`, `UsersService` |
| | Perubahan role berlaku seketika (tidak tersimpan di JWT) | cache Redis ber-versi, `AccessControlService.invalidateAll()` |
| | Link menu dari admin divalidasi (anti stored XSS/phishing) | `isSafeMenuPath()` (backend) + `isSafeMenuHref()` (frontend) |
| | Otorisasi level objek (anti IDOR) | `FilesService.findAccessibleFile()`: milik orang lain dijawab 404 |
| | Admin tidak bisa menurunkan/menonaktifkan diri sendiri | `UsersService.update()` |
| | ID tidak bisa ditebak | UUID primary key (`AppBaseEntity`) |
| **A02 Cryptographic Failures** | Password Argon2id (parameter OWASP) | `PasswordHasher` |
| | Secret minimal 32 karakter, access ≠ refresh, placeholder ditolak di production | `env.schema.ts` |
| | Cookie `Secure` wajib di production, HSTS | `env.schema.ts`, `setup-app.ts` |
| | Perbandingan rahasia constant-time | `safeEqual()` di `crypto.util.ts` |
| **A03 Injection** | Query selalu ber-parameter | Repository (`:param`), seed (`$1`) |
| | Escape wildcard LIKE | `escapeLikePattern()` |
| | Validasi input ketat + tolak properti tak dikenal | `I18nValidationPipe` (`whitelist`, `forbidNonWhitelisted`) |
| | Larangan `eval`/`new Function`/child process | ESLint (`no-eval`, `security/*`) |
| | TypeScript strict + ESLint type-aware (`strictTypeChecked`), dicek saat mengetik & di CI | `eslint.config.mjs`, `.vscode/settings.json` |
| **A04 Insecure Design** | Rate limit per IP + lockout per akun (dihitung atomik sebelum cek password) | `@Throttle`, `LoginAttemptService` |
| | Lupa password: respons selalu 202, token 256-bit di-hash, 30 menit, sekali pakai (GETDEL) | `PasswordResetService`, `AuthService.requestPasswordReset()` |
| | Pesan login seragam + timing seragam (anti user enumeration) | `AuthService.login()` + `verifyDummy()` |
| | Batas ukuran body, file, halaman, timeout request | `APP_BODY_LIMIT`, Multer limits, `MAX_PAGE_SIZE`, `TimeoutInterceptor` |
| | Deploy tidak mematahkan klien: versi API, kontrak API, migration expand/contract | `@Version`, `@Deprecated`, `api-contract/`, `migration-safety.ts` ([API-VERSIONING.md](API-VERSIONING.md)) |
| **A05 Security Misconfiguration** | Security header (CSP, nosniff, frame, referrer, HSTS) | `app.useSecurityHeaders()` |
| | CORS allow-list, wildcard ditolak | `CORS_ORIGINS` + validasi |
| | Swagger hanya development | `configuration.ts` (`swagger.enabled`) |
| | Error internal tidak bocor ke klien; kegagalan pihak ketiga → 503 umum | `AllExceptionsFilter` |
| | Respons API tidak di-cache browser/proxy (`Cache-Control: no-store`) | `setup-app.ts` |
| | Production menolak start dengan secret contoh, Redis tanpa password, cookie tidak Secure | `env.schema.ts` |
| | Container non-root, read-only, tanpa capability | `Dockerfile`, `docker-compose.yml` |
| **A06 Vulnerable Components** | `npm audit` di CI, lockfile wajib, versi dipin | `npm run audit:deps`, CI `security` job |
| | Update otomatis, verifikasi tanda tangan paket, SBOM | Dependabot, `npm audit signatures`, artifact `sbom` |
| **A07 Identification & Auth Failures** | Token di cookie HttpOnly (tidak bisa dibaca JS), prefix `__Host-`/`__Secure-` di HTTPS | `AuthCookieService`, `authCookieNames()` |
| | Pencabutan semua sesi atomik + epoch (login yang berjalan bersamaan ikut batal) | `SessionService.revokeAllForUser()` |
| | Access token pendek + refresh rotation + reuse detection | `TokenService`, `SessionService.rotate()` |
| | Sesi server-side: logout/ganti password/nonaktif berlaku seketika | `SessionService`, `UserAccessChangedListener` |
| | Kebijakan password (12+ karakter, kompleks, maks 128) | `PASSWORD_POLICY` |
| | CSRF | `app.enableCsrfProtection()` + SameSite cookie |
| **A08 Software & Data Integrity** | Validasi tipe file via magic number | `file-signature.util.ts` |
| | Checksum SHA-256 file | `StoredFile.checksumSha256` |
| | Webhook keluar ditandatangani HMAC + id event | `WebhookNotificationChannel` |
| | Webhook masuk: signature, timestamp, anti-replay (pada signature), idempotensi (pada id di body tertandatangani), fail closed | `WebhookVerifier`, `@WebhookEndpoint()` |
| | Respons pihak ketiga divalidasi skema zod & dibatasi ukurannya | `ResilientHttpClient` (`schema`, `maxResponseBytes`) |
| **A09 Logging & Monitoring Failures** | Audit log event keamanan (login, gagal login, reuse token, CRUD) | `AuditService`, `AuditAction` |
| | Log terstruktur + request id + redaksi data sensitif | `AppLoggerModule` (`REDACT_PATHS`) |
| **A10 SSRF** | Klien HTTP keluar: hanya path relatif, redirect ditolak, kredensial di URL ditolak, allow-list host (wajib di production), HTTPS di production | `ResilientHttpClient`, `HttpClientFactory` |

## 2. Aturan wajib (DO / DON'T)

### Input & output
- ✅ Setiap input (body, query, param) **wajib** lewat DTO dengan decorator `class-validator` dan pesan `msg('...')`.
- ✅ Parameter ID divalidasi: `@Param('id', ParseUUIDPipe)`.
- ✅ Kembalikan **Response DTO** (`XxxResponseDto.fromEntity`), jangan entity langsung.
- ❌ Jangan `Object.assign(entity, dto)` (mass assignment); assign field satu per satu.
- ❌ Jangan menerima field sensitif dari klien (`role`, `ownerId`, `isActive`) kecuali endpoint admin yang memang ditujukan untuk itu.

### Database
- ✅ Semua query di repository, pakai parameter `:nama` / `$1`.
- ✅ Perubahan skema hanya lewat migration yang di-review (`npm run migration:generate`).
- ❌ Jangan pernah menggabungkan string input ke SQL, termasuk `ORDER BY`. Untuk sorting dinamis, gunakan allow-list kolom.
- ❌ Jangan aktifkan `synchronize`.

### Autentikasi & otorisasi
- ✅ Route baru otomatis terlindungi. Gunakan `@Public()` hanya jika benar-benar publik, dan beri komentar alasannya.
- ✅ Untuk data milik user, **selalu** cek kepemilikan di service (lihat `FilesService`). Jika tidak berhak, jawab 404.
- ✅ Operasi sensitif ditulis ke audit log (`AuditService.record`).
- ❌ Jangan menaruh data sensitif di JWT. JWT hanya ditandatangani, tidak dienkripsi.

### Rahasia & konfigurasi
- ✅ Semua rahasia dari environment / secret manager, divalidasi di `env.schema.ts`.
- ❌ Jangan commit `.env`, key, atau password. CI menjalankan gitleaks.
- ❌ Jangan log password, token, cookie, header `Authorization`, atau isi file. Tambahkan field baru ke `REDACT_PATHS` bila perlu.

### Error handling
- ✅ Lempar error bisnis dari `<modul>.errors.ts` (kode stabil + kunci i18n).
- ❌ Jangan kirim `error.message` / stack trace dari library ke klien.

### File upload
- ✅ Gunakan pipeline `FilesService`: batas ukuran, allow-list MIME, cek magic number, key dari server.
- ❌ Jangan izinkan SVG/HTML (bisa XSS), jangan memakai nama file dari user sebagai path.
- ✅ Download lewat API (`StreamableFile` + `Content-Disposition: attachment`) atau presigned URL berumur pendek.

### Integrasi pihak ketiga
- ✅ Selalu lewat `HttpClientFactory` (timeout, retry, circuit breaker, allow-list host).
- ✅ Panggilan lambat/tidak andal lewat queue.
- ✅ Webhook masuk wajib lewat `WebhookVerifier.verify()` lalu `claimEvent()` dengan id dari body. Jangan pernah memakai header yang tidak ditandatangani untuk keputusan keamanan.

## 3. Checklist code review (salin ke deskripsi PR)

```markdown
- [ ] Semua input lewat DTO tervalidasi; tidak ada properti yang diterima tanpa validasi
- [ ] Tidak ada SQL hasil penggabungan string; query hanya di repository
- [ ] Setiap route punya kebijakan akses (@RequirePermissions/@Authenticated); @Public() hanya dengan alasan tertulis
- [ ] Tidak ada pengecekan nama role di kode (`role === 'admin'`); selalu cek permission
- [ ] Permission baru terdaftar di katalog + label id/en
- [ ] Data milik user dicek kepemilikannya (anti IDOR)
- [ ] Response memakai Response DTO, tidak membocorkan field internal
- [ ] Operasi sensitif tercatat di audit log
- [ ] Aksi audit baru ditambahkan ke `AuditAction` (dan ke daftar filter frontend); perubahan hak akses dipertimbangkan untuk aturan `admin.sensitive-change`
- [ ] Endpoint publik yang bisa diotomasi (login, registrasi, formulir) memakai `@RequireCaptcha()` selain rate limit
- [ ] Upload file hanya lewat `FilesService` (validasi tipe + scan antivirus); tidak ada jalur simpan file yang melewati scan
- [ ] Tidak ada query yang mengubah/menghapus `audit_logs` (tabel append-only)
- [ ] Tidak ada secret/PII di kode, log, atau pesan error
- [ ] Teks untuk user memakai i18n (id & en)
- [ ] Ada unit test untuk aturan bisnis & aturan keamanan yang baru
- [ ] Migration di-review (jika ada perubahan entity) dan hanya *expand* (tanpa DROP/RENAME/TYPE/NOT NULL)
- [ ] Tidak ada breaking change API; jika ada → versi baru + @Deprecated, `api-contract/openapi.json` direview
- [ ] Endpoint baru tidak memakai @SkipIpWhitelist() (kecuali disetujui security review)
- [ ] npm run check lulus (format, lint, typecheck, test); npm audit bersih
```

## 4. Kebijakan dependency

- Tambah dependency baru hanya jika benar-benar perlu. Cek: masih dipelihara, lisensi, jumlah pengguna, dan `npm audit`.
- Jangan pakai paket yang membawa kerentanan HIGH/CRITICAL. Jika tidak ada pilihan, dokumentasikan risikonya dan mitigasinya.
- Jika kerentanan ada di dependency transitif dan perbaikannya hanya berupa downgrade, gunakan `overrides` yang
  sempit di `package.json` (contoh: `"@nestjs/cli": { "minimatch": "11.0.13" }`) dan hapus setelah paket induknya diperbarui.
- Update dependency rutin (minimal bulanan) melalui PR terpisah. Dependabot membuka PR-nya otomatis.
- Penanganan CVE (batas waktu perbaikan, langkah, SBOM): [SECURITY-COMPLIANCE.md](SECURITY-COMPLIANCE.md#6-cve--penanganan-kerentanan-dependency).
