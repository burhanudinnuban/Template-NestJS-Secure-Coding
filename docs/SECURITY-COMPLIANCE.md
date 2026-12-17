# Pemetaan Kepatuhan Keamanan — ISO 27001, OWASP, CWE, CVE

Dokumen ini memetakan kontrol keamanan di template (backend **dan** frontend) ke standar yang dipakai
PT Waskita Karya. Gunakan sebagai bahan *Statement of Applicability* (SoA), referensi security review,
dan daftar bukti untuk audit.

> **Penting: ini bukan sertifikasi.** ISO/IEC 27001 mensyaratkan sistem manajemen (ISMS): penilaian
> risiko, kebijakan, SDM, pemasok, dan audit internal. Kode program saja tidak bisa memenuhinya. OWASP
> Top 10 juga menyatakan dirinya bukan standar atau checklist kepatuhan. Yang bisa dijamin template ini
> adalah **kontrol teknis aplikasi** beserta bukti penerapannya. Kontrol yang bertanda 🏢 harus dipenuhi
> oleh tim infrastruktur atau organisasi.

| Tanda | Arti |
| --- | --- |
| ✅ | Diterapkan di kode template dan aktif secara default |
| 🟡 | Tersedia sebagian, atau wajib dikonfigurasi saat deploy |
| 🏢 | Tanggung jawab organisasi / infrastruktur (di luar kode aplikasi) |
| ❌ | Belum ada di template (*gap*), lihat [bagian 7](#7-gap--rekomendasi) |

Detail implementasi per kontrol: [SECURE-CODING.md](SECURE-CODING.md) (backend),
[frontend SECURE-CODING.md](../../frontend/docs/SECURE-CODING.md), [IP-WHITELIST.md](IP-WHITELIST.md),
[API-VERSIONING.md](API-VERSIONING.md), [SECURITY-FEATURES.md](SECURITY-FEATURES.md) (MFA, audit trail, analitik,
detektor peringatan, antivirus, CAPTCHA).

## 1. ISO/IEC 27001:2022 — Annex A (kontrol yang relevan untuk aplikasi)

| Kontrol | Status | Penerapan |
| --- | --- | --- |
| 5.15 Access control | ✅ | Deny by default: endpoint tanpa kebijakan akses ditolak 403 (`PermissionsGuard`). RBAC berbasis permission. IP whitelist API. |
| 5.17 Authentication information | ✅ | Password Argon2id, kebijakan 12–128 karakter, token reset 256-bit di-hash dan sekali pakai. Secret dari env, divalidasi, placeholder ditolak di production. |
| 5.18 Access rights | ✅ | Peran diatur superadmin dan berlaku seketika. Tidak bisa memberi hak di luar hak sendiri. User tidak bisa mengubah peran atau menonaktifkan diri sendiri. |
| 5.28 Collection of evidence | ✅ | Audit log (aktor, aksi, target, IP, user agent, request id) untuk login, gagal login, MFA, reuse token, malware, ekspor audit, dan semua perubahan data admin. Filter + ekspor CSV untuk auditor. |
| 5.33 Protection of records | ✅ | Audit log **append-only** (trigger database menolak UPDATE/DELETE/TRUNCATE), disegel rantai HMAC-SHA256 + endpoint cek integritas, hanya bisa dibaca dengan `audit.read`. Salinan `headHash` di luar aplikasi dan masa retensi 🏢. |
| 5.34 Privacy and protection of PII | 🟡 | Redaksi data sensitif di log, tidak ada PII di JWT, response DTO tanpa field internal, analitik menyimpan template route (bukan URL asli) dan menghapus data IP otomatis (`ANALYTICS_RETENTION_DAYS`). CAPTCHA tanpa pihak ketiga. Kebijakan retensi/hapus data sesuai **UU PDP No. 27/2022** 🏢. |
| 8.2 Privileged access rights | ✅ | Hak istimewa dipisah: `superadmin` (konfigurasi sistem: peran, IP whitelist, integrasi — permission ini tidak bisa diberikan ke peran lain) dan `admin` (flow aplikasi: pengguna, menu, file). Permission granular, anti privilege escalation. **MFA TOTP wajib** untuk `superadmin` (terkunci) dan `admin` (bisa diwajibkan per role): tanpa MFA semua permission diblokir. Perubahan hak akses memicu peringatan `admin.sensitive-change`. |
| 8.3 Information access restriction | ✅ | Permission per endpoint, cek kepemilikan data (anti IDOR), IP whitelist (master `.env` + database). |
| 8.4 Access to source code | 🏢 | Branch protection, review wajib, CODEOWNERS di Git server. |
| 8.5 Secure authentication | ✅ | Cookie HttpOnly + `__Host-`, refresh token rotation + reuse detection, sesi server-side, lockout per akun, anti user enumeration, MFA TOTP (anti replay, recovery code sekali pakai), CAPTCHA proof-of-work di login & lupa password. |
| 8.6 Capacity management | ✅ | Rate limit per IP, batas body/file/halaman, timeout request, batas entri whitelist, log anti-banjir. |
| 8.7 Protection against malware | ✅ | Upload: allow-list MIME + cek magic number, tanpa SVG/HTML, nama file dari server, **scan ClamAV** sebelum disimpan (arsip ikut dipindai, *fail closed*, aktif default di production). |
| 8.8 Management of technical vulnerabilities | ✅ | `npm audit` di CI, Dependabot, `npm audit signatures`, SBOM CycloneDX, scan image container dengan Trivy (lihat [bagian 6](#6-cve--penanganan-kerentanan-dependency)). |
| 8.9 Configuration management | ✅ | Semua konfigurasi divalidasi zod saat start. Production menolak start dengan konfigurasi tidak aman. Image Docker dari Dockerfile yang direview. |
| 8.10 Information deletion | 🏢 | Endpoint hapus tersedia. Kebijakan retensi dan penghapusan permanen ditetapkan organisasi. |
| 8.11 Data masking | ✅ | Redaksi log (`REDACT_PATHS`), response DTO, pesan error umum. |
| 8.12 Data leakage prevention | ✅ | `Cache-Control: no-store`, error internal tidak bocor, token tidak bisa dibaca JavaScript, BFF hanya meneruskan header yang diizinkan. |
| 8.13 Information backup | 🏢 | Backup/PITR PostgreSQL dan MinIO. |
| 8.15 Logging | ✅ | Log JSON terstruktur (Pino) dengan request id, audit log tersegel, log penolakan IP, log pemakaian API deprecated, catatan setiap request API (analitik). |
| 8.16 Monitoring activities | ✅ | Health check `live`/`ready`, dashboard analitik API, **detektor peringatan** (13 aturan: brute force, password spraying, pencurian token, pemindaian endpoint, lonjakan error, malware, …) dengan notifikasi high/critical. Integrasi SIEM 🏢. |
| 8.17 Clock synchronization | 🏢 | NTP di server. Semua waktu disimpan `timestamptz` (UTC). |
| 8.20 Networks security | 🟡 | IP whitelist di application layer. Firewall/WAF 🏢. |
| 8.21 Security of network services | ✅ | HSTS, cookie `Secure` wajib di production. TLS ke database (`DB_SSL=true`) wajib di production dengan verifikasi sertifikat (aplikasi menolak start). Terminasi TLS di reverse proxy 🏢. |
| 8.22 Segregation of networks | 🟡 | Arsitektur BFF: backend hanya untuk jaringan internal (syarat deploy, lihat README). |
| 8.23 Web filtering | ✅ | Panggilan keluar hanya ke host di allow-list (`OUTBOUND_ALLOWED_HOSTS`), HTTPS, tanpa redirect. |
| 8.24 Use of cryptography | 🟡 | Argon2id, AES-256-GCM untuk secret MFA, HMAC-SHA256 (webhook, rantai audit, CAPTCHA), kunci per keperluan diturunkan HKDF, SHA-256 checksum file, perbandingan constant-time. Enkripsi *at rest* DB/MinIO 🏢. |
| 8.25 Secure development life cycle | ✅ | Standar ini, generator kode sesuai standar, CI gate (format, lint, typecheck, test, build, audit, secret scan), checklist PR. |
| 8.26 Application security requirements | ✅ | [SECURE-CODING.md](SECURE-CODING.md): aturan wajib + checklist review. |
| 8.27 Secure system architecture | ✅ | *Defense in depth*, deny by default, fail closed, BFF, port/adapter untuk pihak ketiga ([ARCHITECTURE.md](ARCHITECTURE.md)). |
| 8.28 Secure coding | ✅ | TypeScript strict + ESLint `strictTypeChecked` + `eslint-plugin-security`, cek otomatis saat mengetik dan format saat simpan, `--max-warnings=0` di CI. |
| 8.29 Security testing | 🟡 | Unit test aturan keamanan (guard, validasi IP, CSRF, XFF, dll.) dan e2e. DAST/pentest sebelum go-live 🏢. |
| 8.31 Separation of environments | ✅ | `NODE_ENV` divalidasi, Swagger hanya development, nilai default aman hanya di luar production. |
| 8.32 Change management | ✅ | Migration di-review + cek keamanan migration, kontrak API, versioning API, deprecation header ([API-VERSIONING.md](API-VERSIONING.md)). |
| 8.33 Test information | 🟡 | Seed memakai password dari env (tidak ada password tertanam). Larangan memakai data production untuk test 🏢. |

## 2. OWASP Top 10:2025

`SECURE-CODING.md` memakai penomoran edisi 2021. Tabel ini memakai edisi 2025: SSRF masuk A01,
*Software Supply Chain* dan *Exceptional Conditions* menjadi kategori baru.

| Kategori 2025 | Status | Kontrol utama |
| --- | --- | --- |
| **A01 Broken Access Control** (termasuk SSRF) | ✅ | Guard global berurutan IP whitelist → rate limit → JWT → permission. Deny by default. Anti IDOR. Anti privilege escalation. CORS allow-list. CSRF trusted origin. SSRF: allow-list host, tanpa redirect, path relatif. |
| **A02 Security Misconfiguration** | ✅ | Security header + CSP nonce, Swagger hanya dev, validasi env + tolak start jika tidak aman, container non-root/read-only/`cap_drop: ALL`, `no-store`. |
| **A03 Software Supply Chain Failures** | ✅ | Lockfile + `npm ci`, `npm audit` (CVE), `npm audit signatures`, SBOM, Dependabot, gitleaks, GitHub Actions di-pin per commit SHA, scan image dengan Trivy, npm/npx dihapus dari image runtime. |
| **A04 Cryptographic Failures** | ✅ | Argon2id, AES-256-GCM, secret ≥ 32 karakter dan wajib unik di production, HSTS, cookie `Secure`, `DB_SSL` wajib di production, constant-time compare. Enkripsi at rest 🏢. |
| **A05 Injection** | ✅ | Query ber-parameter, escape `LIKE`, DTO whitelist + `forbidNonWhitelisted`, CSP ketat (anti XSS), larangan `eval`/child process (ESLint). |
| **A06 Insecure Design** | ✅ | Rate limit + lockout, anti user enumeration, batas sumber daya, master IP di `.env` + anti self-lockout, expand/contract + versioning (deploy tidak mematahkan klien). |
| **A07 Authentication Failures** | ✅ | Cookie HttpOnly, rotation + reuse detection, pencabutan sesi seketika, kebijakan password, MFA TOTP (wajib untuk superadmin & admin), CAPTCHA proof-of-work, peringatan brute force/spraying. |
| **A08 Software or Data Integrity Failures** | ✅ | Magic number + checksum file, webhook HMAC + anti-replay, validasi skema respons vendor, kontrak API, cek keamanan migration. |
| **A09 Security Logging & Alerting Failures** | ✅ | Audit log tersegel + append-only, log terstruktur + redaksi, request id, analitik API, detektor peringatan dengan notifikasi. Penerusan ke SIEM 🏢. |
| **A10 Mishandling of Exceptional Conditions** | ✅ | Filter error global (tanpa stack trace ke klien), **fail closed** (IP whitelist, BFF tanpa IP klien, webhook), timeout + circuit breaker, konfigurasi salah = gagal start, ESLint `no-floating-promises`/`no-misused-promises`. |

## 3. OWASP API Security Top 10:2023

| Risiko | Status | Kontrol |
| --- | --- | --- |
| API1 Broken Object Level Authorization | ✅ | Cek kepemilikan di service (milik orang lain → 404), UUID, `ParseUUIDPipe`. |
| API2 Broken Authentication | ✅ | Lihat A07. Login dibatasi rate limit + lockout + CAPTCHA, MFA, token tidak di JavaScript. |
| API3 Broken Object Property Level Authorization | ✅ | DTO input whitelist (tanpa mass assignment), response DTO eksplisit (tanpa field internal). |
| API4 Unrestricted Resource Consumption | ✅ | Rate limit, `APP_BODY_LIMIT`, batas upload, `MAX_PAGE_SIZE`, timeout, batas ukuran respons vendor. |
| API5 Broken Function Level Authorization | ✅ | `@RequirePermissions` di setiap endpoint, endpoint tanpa kebijakan otomatis 403, cek permission (bukan nama peran). |
| API6 Unrestricted Access to Sensitive Business Flows | ✅ | CAPTCHA proof-of-work sekali pakai (lebih berat untuk IP yang sering gagal), lockout login, rate limit lupa password, respons seragam, deteksi brute force/password spraying. |
| API7 Server Side Request Forgery | ✅ | `ResilientHttpClient`: allow-list host, HTTPS di production, redirect ditolak, kredensial di URL ditolak. |
| API8 Security Misconfiguration | ✅ | Lihat A02. CORS tanpa wildcard, Swagger dev only, IP whitelist. |
| API9 Improper Inventory Management | ✅ | Versi di URL, kontrak OpenAPI (`api-contract/openapi.json`) sebagai inventaris endpoint, header `Deprecation`/`Sunset`, log pemakaian versi lama. |
| API10 Unsafe Consumption of APIs | ✅ | Respons vendor divalidasi skema zod + dibatasi ukurannya, timeout/retry/circuit breaker, webhook masuk diverifikasi. |

## 4. CWE Top 25 — edisi 2025

MITRE memperbarui daftar ini setiap tahun. Perbarui tabel saat edisi baru terbit.

| # | CWE | Status | Mitigasi |
| --- | --- | --- | --- |
| 1 | CWE-79 Cross-site Scripting | ✅ | React escape otomatis, CSP nonce + `strict-dynamic`, larangan `dangerouslySetInnerHTML` (ESLint), validasi link menu, upload tanpa SVG/HTML. |
| 2 | CWE-89 SQL Injection | ✅ | Query ber-parameter di repository, escape `LIKE`, sorting dinamis wajib lewat allow-list kolom (aturan SECURE-CODING). |
| 3 | CWE-352 CSRF | ✅ | Cek Origin/Referer terhadap `CORS_ORIGINS` + cookie SameSite. |
| 4 | CWE-862 Missing Authorization | ✅ | `PermissionsGuard` deny by default: tidak mungkin lupa memasang otorisasi. |
| 5 | CWE-787 Out-of-bounds Write | N/A | Node.js/TypeScript memakai memori terkelola. Native dependency dipantau lewat proses CVE. |
| 6 | CWE-22 Path Traversal | ✅ | Key objek dari server (UUID), BFF menolak segmen `.`/`..`, nama file user tidak dipakai sebagai path. |
| 7 | CWE-416 Use After Free | N/A | Memori terkelola (lihat #5). |
| 8 | CWE-125 Out-of-bounds Read | N/A | Memori terkelola (lihat #5). |
| 9 | CWE-78 OS Command Injection | ✅ | Tidak ada eksekusi perintah OS. `child_process` dilarang ESLint (`security/detect-child-process`). |
| 10 | CWE-94 Code Injection | ✅ | `eval`/`new Function`/`implied-eval` dilarang ESLint. CSP tanpa `unsafe-eval` di production. |
| 11 | CWE-120 Classic Buffer Overflow | N/A | Memori terkelola (lihat #5). |
| 12 | CWE-434 Unrestricted File Upload | ✅ | Allow-list MIME + magic number, batas ukuran, scan antivirus ClamAV (fail closed), bucket privat, download sebagai attachment. |
| 13 | CWE-476 NULL Pointer Dereference | ✅ | `strictNullChecks` + ESLint `strictTypeChecked` (`no-non-null-assertion`, `no-unnecessary-condition`). Error tak terduga ditangkap filter global, proses tidak berhenti. |
| 14 | CWE-121 Stack-based Buffer Overflow | N/A | Memori terkelola (lihat #5). |
| 15 | CWE-502 Deserialization of Untrusted Data | ✅ | Hanya `JSON.parse` dengan validasi skema (DTO/zod). Tidak ada deserializer objek arbitrer. |
| 16 | CWE-122 Heap-based Buffer Overflow | N/A | Memori terkelola (lihat #5). |
| 17 | CWE-863 Incorrect Authorization | ✅ | Permission dihitung server-side dari database (tidak dari JWT), cache ber-versi, test guard. |
| 18 | CWE-20 Improper Input Validation | ✅ | Semua input lewat DTO bervalidasi, properti tak dikenal ditolak, validasi IP/CIDR ketat, env divalidasi zod. |
| 19 | CWE-284 Improper Access Control | ✅ | Lihat A01: urutan guard global, IP whitelist, RBAC. |
| 20 | CWE-200 Exposure of Sensitive Information | ✅ | Response DTO, redaksi log, error umum, `no-store`, Swagger dev only. |
| 21 | CWE-306 Missing Authentication for Critical Function | ✅ | Endpoint publik wajib ditandai `@Public()` secara eksplisit. Health check publik tidak berisi data. |
| 22 | CWE-918 SSRF | ✅ | Lihat API7. |
| 23 | CWE-77 Command Injection | ✅ | Lihat #9. |
| 24 | CWE-639 Authorization Bypass Through User-Controlled Key | ✅ | Cek kepemilikan data di service (IDOR → 404), UUID tidak bisa ditebak. |
| 25 | CWE-770 Allocation of Resources Without Limits | ✅ | Rate limit, batas body/upload/halaman/entri, cache dan map in-memory berukuran maksimum, timeout. |

## 5. Gerbang otomatis (CI & editor)

| Tahap | Yang dicek | Gagal jika |
| --- | --- | --- |
| Editor (saat mengetik/simpan) | ESLint strict + security, Prettier, TypeScript | — (peringatan langsung di editor, auto-fix saat simpan) |
| `npm run check` (lokal, sebelum push) | format, lint, typecheck, test | ada pelanggaran |
| CI `quality` | `format:check`, `lint --max-warnings=0`, `typecheck`, `test:cov` (termasuk kontrak API & cek migration), `build` | ada error, warning, test gagal, breaking change API, migration destruktif |
| CI `security` | `npm audit` (HIGH/CRITICAL), `npm audit signatures`, SBOM, gitleaks | ada CVE tinggi/kritis, tanda tangan paket tidak valid, secret ter-commit |
| CI `e2e` (backend) | alur end-to-end dengan PostgreSQL/Redis/MinIO (termasuk MFA, CAPTCHA, audit append-only, peringatan pencurian token) | test gagal |
| CI `container` | build image + Trivy (paket OS & dependency) | ada CVE HIGH/CRITICAL yang sudah ada perbaikannya |
| Dependabot | update dependency, GitHub Actions, base image | — (membuka PR otomatis) |

## 6. CVE — penanganan kerentanan dependency

### Deteksi

- `npm run audit:deps` di setiap PR/push. CI gagal jika ada kerentanan HIGH/CRITICAL di dependency production.
- Dependabot (`.github/dependabot.yml`) membuka PR untuk update npm, GitHub Actions, dan base image
  Docker. Aktifkan juga *Dependabot alerts* dan *security updates* di pengaturan repository.
- `npm audit signatures --omit=dev` memverifikasi tanda tangan registry dan provenance paket production.
- SBOM CycloneDX (`sbom.cdx.json`) diunggah sebagai artifact CI. Impor ke Dependency-Track (atau
  sejenisnya) supaya CVE baru terdeteksi juga untuk versi yang **sudah** berjalan di production.
- Status saat dokumen ini diperbarui (17 Desember 2026): `npm audit` **0 kerentanan** di backend dan frontend.

### Usulan batas waktu perbaikan

Ditetapkan oleh organisasi:

| Tingkat (CVSS) | Batas waktu |
| --- | --- |
| Critical (9.0–10) | ≤ 7 hari, segera jika ada di CISA KEV / sudah dieksploitasi |
| High (7.0–8.9) | ≤ 30 hari |
| Medium (4.0–6.9) | ≤ 90 hari |
| Low | Update rutin bulanan |

### Langkah saat ada CVE baru

1. Cek apakah paket rentan ikut ter-deploy (`npm ls <paket>`; dev-only berisiko lebih rendah) dan apakah fungsi rentannya dipakai.
2. Update ke versi yang sudah diperbaiki (`npm update <paket>` atau naikkan versi induknya), lalu jalankan `npm run check` dan e2e.
3. Jika perbaikan hanya ada di dependency transitif, gunakan `overrides` yang sempit di `package.json`, dan hapus setelah paket induknya diperbarui.
4. Jika belum ada perbaikan: dokumentasikan risiko, mitigasi sementara (WAF rule, matikan fitur), dan tanggal tinjau ulang.

## 7. Gap & rekomendasi

Sudah diterapkan sejak versi sebelumnya dokumen ini: MFA TOTP, scan antivirus upload, CAPTCHA, TLS
database wajib, integritas audit log, scan image container, dan pin GitHub Actions per SHA (lihat
[SECURITY-FEATURES.md](SECURITY-FEATURES.md)).

| Gap | Risiko | Rekomendasi | Bisa ditambahkan ke template? |
| --- | --- | --- | --- |
| SAST tambahan 🟡 | Pola rentan di luar cakupan ESLint | CodeQL atau Semgrep di CI | Ya |
| Penyimpanan audit di luar aplikasi 🟡 | DBA bisa menghapus record terbaru tanpa jejak di rantai | Catat `headHash` berkala, teruskan audit ke SIEM / penyimpanan WORM, tetapkan masa retensi | Sebagian (job ekspor) |
| Scan antivirus asinkron 🟡 | Upload file besar lambat, ClamAV mati = upload ditolak | Queue + status file *pending* sampai bersih | Ya |
| MFA tahan phishing 🟡 | Kode TOTP bisa dipancing lewat situs palsu | WebAuthn / passkey untuk admin | Ya |
| Enkripsi at rest 🏢 | Disk/backup bocor | Enkripsi volume PostgreSQL, SSE di MinIO, backup terenkripsi | — |
| DAST & pentest 🏢 | Celah konfigurasi/logic yang tidak terlihat di kode | OWASP ZAP di staging, pentest sebelum go-live | — |
| WAF, firewall, TLS, NTP, backup 🏢 | — | Standar infrastruktur | — |

## 8. Bukti untuk audit

| Bukti | Lokasi |
| --- | --- |
| Hasil lint/typecheck/test/audit setiap perubahan | Riwayat run GitHub Actions (job `quality`, `security`, `e2e`) |
| SBOM per build | Artifact `sbom` di setiap run CI |
| Review perubahan + checklist keamanan | Pull request (checklist dari SECURE-CODING.md & API-VERSIONING.md) |
| Inventaris endpoint & riwayat perubahannya | `api-contract/openapi.json` + riwayat git |
| Riwayat perubahan skema database | `src/infrastructure/database/migrations/` + riwayat git |
| Jejak aktivitas user & admin | Tabel `audit_logs` (halaman `/audit-logs`, ekspor CSV, permission `audit.read`) |
| Bukti audit log tidak diubah | Hasil `GET /api/v1/audit-logs/integrity` + salinan `headHash` yang disimpan berkala |
| Insiden & penanganannya | Halaman `/security-alerts` (status, penangan, catatan) |
| Pola pemakaian API | Halaman `/analytics` (selama masa retensi) |
| Hasil scan image container | Log job `container` (Trivy) di GitHub Actions |
| Konfigurasi keamanan yang ditegakkan | `src/config/env.schema.ts` (aplikasi menolak start jika dilanggar) |
