# Fitur Keamanan Lanjutan

MFA, audit trail anti-manipulasi, analitik pemakaian API, detektor peringatan keamanan, antivirus
upload, dan CAPTCHA. Dokumen ini menjelaskan cara kerja, konfigurasi, dan hal yang wajib
diperhatikan saat operasional. Pemetaan ke ISO 27001/OWASP/CWE ada di
[SECURITY-COMPLIANCE.md](SECURITY-COMPLIANCE.md).

| Fitur | Default | Permission | Halaman frontend |
| --- | --- | --- | --- |
| [MFA (TOTP)](#1-mfa-totp) | aktif, **wajib** untuk role `superadmin` dan `admin` | login | `/profile` |
| [Audit trail](#2-audit-trail) | aktif, tersegel HMAC | `audit.read` | `/audit-logs` |
| [Analitik API](#3-analitik-api) | aktif, retensi 30 hari | `analytics.read` | `/analytics` |
| [Detektor peringatan](#4-detektor-peringatan-keamanan) | aktif | `security-alerts.read` / `.manage` | `/security-alerts` |
| [Antivirus upload](#5-antivirus-upload-clamav) | aktif di **production** | — | — |
| [CAPTCHA](#6-captcha-proof-of-work) | aktif | publik | login, lupa password |

## 1. MFA (TOTP)

- Kode 6 digit setiap 30 detik (RFC 6238). Bisa dipakai di Google Authenticator, Microsoft
  Authenticator, dan aplikasi sejenis. Saat aktivasi, user mendapat 10 *recovery code* sekali pakai.
- Role bisa ditandai **wajib MFA** (`roles.mfa_required`; role `superadmin` dan `admin` sudah aktif lewat
  migration — untuk `superadmin` tidak bisa dimatikan, `ROLE_MFA_LOCKED`).
  User dengan role tersebut yang belum mendaftar tetap bisa login, tetapi **semua permission-nya
  diblokir** sampai MFA diaktifkan. Frontend langsung mengarahkannya ke halaman profil.
- Secret TOTP disimpan terenkripsi AES-256-GCM. Recovery code disimpan sebagai HMAC, bukan teks asli.
  Kuncinya diturunkan (HKDF) dari `MFA_ENCRYPTION_KEY`.
- Setiap kode hanya berlaku satu kali (anti *replay*). Gagal memasukkan kode ikut dihitung lockout
  akun, sama seperti password salah.
- Mengaktifkan MFA mencabut semua sesi lain. Admin bisa me-reset MFA user yang kehilangan perangkat
  (MFA superadmin hanya bisa di-reset superadmin lain):
  `POST /api/v1/users/:id/mfa/reset` (tercatat di audit dan memicu peringatan).

> ⚠️ Isi `MFA_ENCRYPTION_KEY` **sebelum** ada user yang mendaftar, dan jangan pernah menggantinya.
> Kalau kunci berubah, semua MFA yang sudah terdaftar tidak bisa dipakai lagi. Kunci ini wajib di
> production dan harus berbeda dari secret JWT.

## 2. Audit trail

Setiap login, gagal login, perubahan data oleh admin, ekspor audit, dan deteksi malware dicatat:
aktor, aksi, target, IP, user agent, request id, dan metadata.

**Anti-manipulasi (tamper evidence).** Setiap record disegel dalam rantai HMAC-SHA256:
`hash = HMAC(kunci, prev_hash + isi record)`. Urutannya dijaga nomor `seq` dan *advisory lock*.
Mengubah, menghapus, atau menyisipkan satu record akan memutus rantai dari titik itu.

**Append-only di level database.** Trigger PostgreSQL menolak `UPDATE`, `DELETE`, dan `TRUNCATE`
pada tabel `audit_logs`, termasuk dari user database aplikasi
(`audit_logs is append-only: … is not allowed`).

| Endpoint | Fungsi |
| --- | --- |
| `GET /api/v1/audit-logs` | daftar + filter (aksi, aktor, target, rentang waktu, status segel) |
| `GET /api/v1/audit-logs/export` | CSV maks. 10.000 baris (aman dari *CSV/formula injection*); ekspor ikut dicatat sebagai `audit.exported` |
| `GET /api/v1/audit-logs/integrity` | hitung ulang seluruh rantai (berat: maks. 3×/menit) |

Hal yang perlu diperhatikan:

- **Simpan `headHash` di luar aplikasi.** Rantai bisa mendeteksi perubahan di tengah, tetapi tidak
  bisa mendeteksi record *terbaru* yang dihapus oleh orang yang punya akses DBA. Catat `headHash`
  dari hasil cek integritas secara berkala (misalnya harian) ke SIEM, tiket, atau email. Saat audit,
  pastikan `headHash` lama masih ada di rantai.
- **Record lama berstatus "tidak tersegel".** Record yang dibuat sebelum fitur ini aktif tidak punya
  segel. Record tersebut dihitung terpisah (`unsealedRecords`) dan tidak membuat hasil cek gagal.
- **Retensi dan penghapusan harus lewat prosedur DBA.** Aplikasi tidak bisa menghapus audit log.
  Pengarsipan atau pemangkasan data lama memerlukan migration atau prosedur yang mematikan trigger
  sementara, disetujui sesuai kebijakan organisasi, dan dicatat.
- `AUDIT_INTEGRITY_KEY` wajib di production dan harus berbeda dari secret lain. Kunci yang diganti
  membuat record lama gagal diverifikasi. Simpan riwayat kunci jika rotasi memang diperlukan.

## 3. Analitik API

Setiap request dicatat: method, **template route** (`/api/v1/users/:id`, bukan URL asli, sehingga ID
dan data di path tidak tersimpan), status, durasi, user, IP, request id, dan kode error. Request ke
route yang tidak ada dicatat sebagai `(unmatched)`. Health check dan `OPTIONS` tidak dicatat.

- Penulisan ke database dibuat bertahap (tiap 2 detik atau 500 baris) dan tidak pernah memperlambat
  request. Jika database bermasalah, buffer dibatasi 10.000 baris dan sisanya dibuang dengan peringatan
  di log.
- `GET /api/v1/analytics/api-traffic?from&to&timezone` (rentang maks. 31 hari): total, persentase
  error, p95 latensi, grafik trafik dan latensi, endpoint tersibuk, kode status/error, IP dan user
  teratas.
- **Privasi (UU PDP No. 27/2022).** Alamat IP adalah data pribadi. Data dihapus otomatis setelah
  `ANALYTICS_RETENTION_DAYS` (default 30, maks. 365) oleh job yang berjalan setiap jam. Cantumkan
  pencatatan ini di kebijakan privasi aplikasi.

## 4. Detektor peringatan keamanan

Detektor memantau setiap request dan setiap record audit. Penghitungnya disimpan di Redis, jadi tetap
akurat walau API berjalan di beberapa instance. Peringatan yang sama untuk subjek yang sama (IP, user,
atau akun) tidak dibuat ulang selama masih terbuka; jumlah kejadiannya yang bertambah.

| Aturan | Tingkat | Dipicu oleh |
| --- | --- | --- |
| `auth.brute-force` | high | ≥ 10 login gagal dari satu IP dalam 10 menit |
| `auth.password-spraying` | high | ≥ 5 akun berbeda dicoba dari satu IP dalam 10 menit |
| `auth.account-locked` | medium | akun terkunci karena terlalu banyak percobaan |
| `auth.mfa-brute-force` | high | ≥ 5 kode MFA salah untuk satu user dalam 15 menit |
| `auth.token-reuse` | **critical** | refresh token lama dipakai lagi (indikasi pencurian sesi). Semua sesi user langsung dicabut |
| `auth.recovery-code-used` | low | user login memakai recovery code |
| `access.denied-burst` | medium | ≥ 20 respons 403 untuk satu user dalam 5 menit (mencari data orang lain / fungsi admin) |
| `recon.not-found-burst` | medium | ≥ 30 respons 404 dari satu IP dalam 5 menit (pemindaian endpoint) |
| `network.blocked-ip` | low | ≥ 10 request ditolak IP whitelist dalam 10 menit |
| `traffic.rate-limited` | medium | ≥ 20 respons 429 dari satu IP dalam 10 menit |
| `system.error-spike` | high | ≥ 20 error 5xx dalam 5 menit (seluruh API) |
| `files.malware-upload` | high | upload ditolak antivirus |
| `admin.sensitive-change` | medium | perubahan sensitif: role dibuat/dihapus, permission atau role ditambahkan, MFA di-reset/dimatikan, IP whitelist diubah |

- Siklus status: `open` → `acknowledged` → `resolved` (catatan maks. 500 karakter, tercatat siapa
  yang menangani). Peringatan yang sudah `resolved` akan dibuat baru jika kejadian terulang.
- Isi `SECURITY_ALERT_RECIPIENT` agar peringatan **high/critical** juga dikirim lewat integrasi
  notifikasi (`NOTIFICATION_DRIVER`), misalnya ke mailbox atau channel tim keamanan.
- Ambang batas diatur di `src/modules/monitoring/alerts/detection-rules.ts`. Setiap aturan punya
  nama dan penjelasan dua bahasa di frontend (`securityAlerts.rules.*`).

## 5. Antivirus upload (ClamAV)

Alur upload: ukuran → allow-list MIME → cek *magic number* → **scan ClamAV** → simpan.

| Hasil scan | Respons | Efek |
| --- | --- | --- |
| Bersih | 201 | file disimpan |
| Terinfeksi | 422 `FILE_MALWARE_DETECTED` | tidak disimpan, audit `file.malware-detected` (beserta nama signature), peringatan `files.malware-upload` |
| ClamAV mati, timeout, atau error | 503 `FILE_SCAN_UNAVAILABLE` | tidak disimpan (**fail closed**) |

- Arsip ikut dipindai (ZIP, termasuk `.docx`/`.xlsx`/`.pptx`).
- Default **aktif di production** (`MALWARE_SCAN_ENABLED` kosong = aktif jika `NODE_ENV=production`).
  Di development aktifkan dengan:
  ```bash
  docker compose --profile scan up -d clamav   # unduh signature ±beberapa menit saat pertama kali
  # .env: MALWARE_SCAN_ENABLED=true
  ```
- Saat start, aplikasi mencatat `clamd reachable at …` atau peringatan jika ClamAV tidak bisa
  dihubungi. ClamAV sengaja **tidak** dimasukkan ke readiness probe: jika ClamAV mati, hanya upload
  yang ditolak, sedangkan API lainnya tetap jalan.
- **clamd tidak punya autentikasi.** Port 3310 hanya boleh diakses dari jaringan internal
  (`docker-compose.yml` mengikatnya ke `127.0.0.1`).
- Siapkan RAM ±2–3 GB untuk container ClamAV, karena saat memperbarui signature clamd memuat database
  kedua untuk sementara.
- `StreamMaxLength` di clamd (default 100M) harus ≥ `UPLOAD_MAX_FILE_SIZE_MB`. Jika lebih kecil, file
  besar ditolak 503.
- Uji dengan **file uji EICAR** dari <https://www.eicar.org> (file standar yang tidak berbahaya, dikenali
  semua antivirus). Jangan pernah meng-commit file EICAR atau memakai malware asli untuk pengujian.
- Scan berjalan sinkron (±0,1 detik untuk file 5 MB). Untuk file sangat besar, pertimbangkan scan
  di queue dengan status file *pending* sampai dinyatakan bersih.

## 6. CAPTCHA (proof-of-work)

CAPTCHA yang di-host sendiri: tidak ada layanan pihak ketiga (tidak ada data user yang dikirim ke
Google/Cloudflare), tidak ada teka-teki gambar (ramah aksesibilitas), dan CSP tidak perlu diubah.
Browser mengerjakan "soal hitungan" kecil di latar belakang selama user mengetik. Bagi user hampir tidak
terasa, tetapi bot harus membayar waktu CPU untuk **setiap** percobaan.

```text
1. GET /api/v1/captcha            → { salt, challenge, maxNumber, expiresAt, signature }
2. browser mencari n ∈ [0, maxNumber] dengan SHA-256(salt + n) = challenge   (rata-rata maxNumber/2 hash)
3. POST /api/v1/auth/login  +  header  X-Captcha: v1.<salt>.<expiresAt>.<n>.<signature>
```

- **Stateless dan sekali pakai.** Soal ditandatangani HMAC (kunci diturunkan HKDF dari
  `JWT_ACCESS_SECRET`, tidak perlu secret baru). Solusi yang sudah dipakai ditolak (`SET NX` di Redis),
  begitu juga yang kedaluwarsa (`CAPTCHA_TTL_SECONDS`, default 5 menit).
- **Eskalasi.** IP dengan ≥ 5 login gagal dalam 15 menit mendapat soal 4× lebih berat.
- Dipasang di `POST /auth/login` dan `POST /auth/forgot-password`. Error: `CAPTCHA_REQUIRED` (header
  tidak ada) dan `CAPTCHA_INVALID` (salah, kedaluwarsa, atau dipakai ulang). Frontend otomatis mencoba
  ulang sekali dengan soal baru.
- Browser membutuhkan *secure context* (HTTPS atau `localhost`) untuk WebCrypto. Jika aplikasi dibuka
  lewat `http://` ke alamat IP, user melihat pesan `CAPTCHA_UNSUPPORTED`.

**Melindungi endpoint publik baru** (registrasi, formulir kontak, dan sejenisnya):

```ts
// backend: controller
@Public()
@RequireCaptcha()            // dari modules/captcha/captcha.guard.ts
@Post('register')
register(@Body() dto: RegisterDto) { … }

// frontend: api.ts — terima token, kirim sebagai header
register: (payload: RegisterPayload, captcha: string | null) =>
  http.post('/auth/register', payload, captchaHeaders(captcha)),

// frontend: saga
yield call(withCaptcha<RegisterPayload, void>, authApi.register, action.payload);

// frontend: form — mulai menghitung saat form dibuka
useEffect(() => { prefetchCaptcha(); }, []);
```

Klien non-browser (script, integrasi) bisa memakai `solveChallenge()` + `formatSolution()` dari
`captcha.crypto.ts`. Integrasi antar-sistem sebaiknya tidak memakai endpoint login user.

> CAPTCHA proof-of-work **menaikkan biaya** serangan otomatis, tetapi tidak membuktikan bahwa
> pemanggilnya manusia. Fitur ini bekerja bersama rate limit per IP, lockout per akun, dan detektor
> peringatan di atas.

## 7. Variabel lingkungan

| Variabel | Default | Keterangan |
| --- | --- | --- |
| `MFA_ENCRYPTION_KEY` | turunan `JWT_ACCESS_SECRET` (non-production) | **wajib di production**, ≥ 32 karakter, unik, jangan diganti setelah ada user terdaftar MFA |
| `MFA_ISSUER` | `APP_NAME` | nama di aplikasi authenticator |
| `AUDIT_INTEGRITY_KEY` | turunan `JWT_ACCESS_SECRET` (non-production) | **wajib di production**, ≥ 32 karakter, unik |
| `ANALYTICS_ENABLED` | `true` | catat setiap request |
| `ANALYTICS_RETENTION_DAYS` | `30` | maks. 365 |
| `SECURITY_ALERTS_ENABLED` | `true` | detektor peringatan |
| `SECURITY_ALERT_RECIPIENT` | — | penerima notifikasi high/critical |
| `MALWARE_SCAN_ENABLED` | `true` jika production | scan ClamAV, fail closed |
| `CLAMAV_HOST` / `CLAMAV_PORT` | `localhost` / `3310` | alamat clamd (jaringan internal) |
| `CLAMAV_TIMEOUT_MS` | `30000` | batas waktu total satu scan |
| `CAPTCHA_ENABLED` | `true` | CAPTCHA login & lupa password |
| `CAPTCHA_MAX_NUMBER` | `100000` | tingkat kesulitan (1.000–1.000.000) |
| `CAPTCHA_TTL_SECONDS` | `300` | masa berlaku soal (30–1.800) |
| `DB_SSL` | `false` | **wajib `true` di production** kecuali database di loopback/unix socket. Sertifikat selalu diverifikasi (CA privat: `NODE_EXTRA_CA_CERTS`) |

## 8. Checklist go-live

- [ ] `MFA_ENCRYPTION_KEY` dan `AUDIT_INTEGRITY_KEY` diisi dari secret manager **sebelum** dipakai, unik, dan dicadangkan dengan aman.
- [ ] Semua superadmin dan admin sudah mendaftarkan MFA dan menyimpan recovery code di tempat aman.
- [ ] Ada minimal **dua** akun superadmin (orang berbeda), supaya MFA superadmin yang kehilangan perangkat bisa
      di-reset tanpa akses langsung ke database. Pekerjaan sehari-hari memakai akun `admin`.
- [ ] `DB_SSL=true` dan sertifikat database valid.
- [ ] ClamAV berjalan di jaringan internal, log start menunjukkan `clamd reachable`, uji dengan file EICAR berhasil ditolak 422.
- [ ] `SECURITY_ALERT_RECIPIENT` diisi, dan ada orang yang memantau `/security-alerts`.
- [ ] Prosedur pencatatan `headHash` audit secara berkala sudah berjalan.
- [ ] Retensi analitik disetujui dan dicantumkan di kebijakan privasi.
- [ ] Secret JWT production **bukan** nilai dari `.env.example` atau dari riwayat git.
