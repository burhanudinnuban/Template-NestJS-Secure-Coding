# IP Whitelist (Allow-list) API

Hanya alamat IP yang terdaftar yang boleh memakai API. Pemeriksaan dilakukan di **application layer**
oleh `IpWhitelistGuard`, guard global **pertama** (sebelum rate limit, autentikasi, dan permission).
Akibatnya, IP yang tidak terdaftar sudah ditolak sebelum bisa mencoba login atau membebani rate limiter.

Daftar IP yang diizinkan berasal dari dua sumber:

| Sumber | Diatur di | Bisa diubah dari aplikasi? | Fungsi |
| --- | --- | --- | --- |
| **Master** | `.env` → `IP_WHITELIST_MASTER` | Tidak (perlu deploy/restart) | IP dasar yang **selalu** diizinkan: server frontend/BFF, jaringan kantor, VPN admin. Mencegah admin terkunci dari aplikasinya sendiri. |
| **Database** | Halaman **Administrasi → IP Whitelist** atau API `/api/v1/ip-whitelist` | Ya, berlaku dalam ±2 detik | Tambahan di atas master: kantor proyek, mitra, IP sementara (bisa diberi tanggal kedaluwarsa). |

Sejalan dengan itu, `CORS_ORIGINS` di `.env` adalah **daftar master origin** (domain frontend yang boleh
memanggil API dari browser) dan tidak dapat diubah dari aplikasi.

## 1. Konfigurasi (`.env`)

```dotenv
IP_WHITELIST_ENABLED=true
# Pisahkan dengan koma. Boleh IP tunggal atau CIDR (IPv4 minimal /8, IPv6 minimal /32).
IP_WHITELIST_MASTER=10.20.0.0/16,203.0.113.10
```

| Variabel | Default | Keterangan |
| --- | --- | --- |
| `IP_WHITELIST_ENABLED` | `true` | `false` hanya jika allow-list sudah diterapkan di lapisan jaringan (firewall/WAF). |
| `IP_WHITELIST_MASTER` | `127.0.0.1,::1` (selain production) | **Wajib** di production jika whitelist aktif. Jika kosong, aplikasi **menolak start**. Entri yang tidak valid juga membuat aplikasi gagal start. |

Yang wajib masuk master di production:

1. **IP server frontend (Next.js)**. Halaman publik memuat menu langsung dari server Next.js
   (`GET /api/v1/menus/public`, server-side rendering). Request ini datang dari IP server itu sendiri.
2. Jaringan admin (kantor/VPN), supaya admin tetap bisa masuk walaupun daftar di database terhapus.

## 2. Dari mana IP klien diketahui?

```text
Browser ──► Reverse proxy / LB ──► Next.js (BFF) ──► Backend
  IP asli     menambahkan IP asli    meneruskan SATU IP    request.ip = IP itu
              ke X-Forwarded-For     (BFF_TRUSTED_PROXY_HOPS) (APP_TRUST_PROXY = alamat BFF)
```

- Backend memakai `request.ip`. Header `X-Forwarded-For` hanya dipercaya jika datang dari alamat di
  `APP_TRUST_PROXY` (biasanya alamat BFF).
- BFF hanya mengambil entri yang ditambahkan proxy tepercaya terdekat (`BFF_TRUSTED_PROXY_HOPS`), lalu
  mengirim tepat satu IP ke backend. Jika IP klien tidak bisa ditentukan, BFF **menolak** request
  (403 `IP_NOT_ALLOWED`). Request tidak pernah diteruskan atas nama server BFF sendiri.

> ⚠️ **Syarat deploy**
> - **Next.js wajib berada di belakang reverse proxy/LB** yang menambahkan IP klien ke
>   `X-Forwarded-For`, dan port Next.js tidak boleh dapat diakses langsung dari internet. Tanpa itu,
>   klien dapat memalsukan IP-nya sendiri dan melewati whitelist.
> - **Backend tidak boleh dapat diakses dari internet**, hanya dari BFF lewat jaringan internal.
> - `APP_TRUST_PROXY` salah → semua user terlihat ber-IP sama (IP BFF). Whitelist jadi tidak berguna,
>   atau justru semua user terblokir.

## 3. Mengelola daftar dari aplikasi

Halaman **Administrasi → IP Whitelist** (`/ip-whitelist`):

- Kartu **Akses Anda** menampilkan IP yang dilihat server, sumber izinnya (*master* / *database*), dan
  daftar master (hanya baca).
- Tabel entri database berisi CIDR, label, status (aktif / nonaktif / kedaluwarsa), dan tanggal
  kedaluwarsa. Tersedia aksi tambah, ubah, aktif/nonaktifkan, dan hapus.

| Permission | Hak |
| --- | --- |
| `ip-whitelist.read` | Melihat halaman dan daftar |
| `ip-whitelist.manage` | Menambah, mengubah, menonaktifkan, menghapus |

Keduanya **khusus Super Administrator** (konfigurasi akses API): tidak bisa diberikan ke peran lain,
termasuk `admin` ([ARCHITECTURE.md](ARCHITECTURE.md#5a-otorisasi-rbac--menu-dinamis)).

### Aturan validasi (backend dan form frontend)

| Aturan | Contoh ditolak | Contoh benar |
| --- | --- | --- |
| IP tunggal atau CIDR yang valid | `10.0.0.256`, `abc` | `203.0.113.10`, `2001:db8::/48` |
| Host bit harus nol (alamat jaringan) | `10.0.0.1/24` | `10.0.0.0/24` |
| Rentang tidak boleh terlalu lebar | `0.0.0.0/0`, `10.0.0.0/7`, `2001::/16` | IPv4 ≥ `/8`, IPv6 ≥ `/32` |
| Tanpa angka nol di depan / zone id | `010.0.0.1`, `fe80::1%eth0` | `10.0.0.1` |
| Tidak duplikat | entri yang sama dua kali | — |
| Tidak sudah tercakup master | `127.0.0.1` jika master berisi `127.0.0.1` | — |
| Kedaluwarsa harus di masa depan | tanggal kemarin | — |
| Maksimal 1.000 entri | — | — |

Alamat disimpan dalam bentuk kanonik. Contoh: `2001:DB8:0::1` disimpan sebagai `2001:db8::1`, dan
`::ffff:10.0.0.1` diperlakukan sebagai `10.0.0.1`.

**Anti terkunci sendiri**: perubahan yang membuat IP Anda saat ini kehilangan akses ditolak dengan
409 `IP_WHITELIST_SELF_LOCKOUT`. Ini berlaku untuk menghapus, menonaktifkan, atau mengganti/mempersempit
CIDR pada entri yang sedang Anda pakai. Gunakan perangkat lain yang tercakup master,
atau tambahkan entri pengganti terlebih dahulu.

Semua perubahan tercatat di audit log (`ip-whitelist.created`, `ip-whitelist.updated`,
`ip-whitelist.deleted`).

### API

| Endpoint | Permission | Fungsi |
| --- | --- | --- |
| `GET /api/v1/ip-whitelist/current` | `ip-whitelist.read` | IP Anda, status whitelist, sumber izin, daftar master |
| `GET /api/v1/ip-whitelist` | `ip-whitelist.read` | Daftar entri (paginasi, `search`, `isActive`) |
| `GET /api/v1/ip-whitelist/:id` | `ip-whitelist.read` | Detail entri |
| `POST /api/v1/ip-whitelist` | `ip-whitelist.manage` | Tambah `{ cidr, label, description?, isActive?, expiresAt? }` |
| `PATCH /api/v1/ip-whitelist/:id` | `ip-whitelist.manage` | Ubah sebagian field |
| `DELETE /api/v1/ip-whitelist/:id` | `ip-whitelist.manage` | Hapus |

## 4. Cara kerja & perilaku saat gangguan

- Setiap instance backend menyimpan daftar efektif (master + entri aktif yang belum kedaluwarsa)
  di memori. Pemeriksaan per request tidak menyentuh database.
- Setelah ada perubahan, sebuah nomor versi di Redis dinaikkan. Instance lain memeriksanya tiap 2 detik
  dan memuat ulang. Selain itu, setiap instance memuat ulang dari database minimal tiap 60 detik.
- Tanggal kedaluwarsa diperiksa di setiap request, jadi entri langsung tidak berlaku saat waktunya habis.
- **Fail closed**: jika database tidak bisa dibaca, daftar terakhir yang berhasil dimuat tetap
  dipakai (dicoba ulang tiap 5 detik). Jika belum pernah berhasil dimuat sama sekali, hanya master
  yang diizinkan. Kegagalan tidak pernah membuat semua IP diizinkan.
- Request yang ditolak dicatat di log (`Request blocked by the IP allow-list`, maksimal sekali per menit
  per IP agar log tidak banjir, dengan jumlah request yang tidak dicatat) dan dijawab:

```json
{ "success": false, "error": { "code": "IP_NOT_ALLOWED", "message": "Akses ditolak: alamat IP Anda belum terdaftar di daftar IP yang diizinkan…" }, "requestId": "…" }
```

## 5. Pengecualian & batasan

- **Health check** (`/api/health/live`, `/api/health/ready`) tidak diperiksa (`@SkipIpWhitelist()`),
  supaya orchestrator/load balancer tetap bisa memantau. Endpoint ini tidak berisi data dan tidak
  diteruskan BFF ke browser. Batasi aksesnya di jaringan internal.
- Path yang **tidak ada** dijawab `404` sebelum guard berjalan, jadi IP yang tidak terdaftar masih bisa
  membedakan path yang ada (403) dan tidak ada (404). Tidak ada data yang bocor. Jika ini perlu ditutup,
  pasang allow-list juga di reverse proxy/WAF (*defense in depth*).
- Jangan menambahkan `@SkipIpWhitelist()` ke endpoint lain tanpa persetujuan security review. Webhook
  dari vendor lebih aman ditambahkan sebagai entri database berisi IP vendor tersebut.
- Whitelist IP **bukan** pengganti autentikasi. Semua endpoint tetap wajib login dan permission
  sesuai kebijakannya.

## 6. Troubleshooting

| Gejala | Penyebab umum | Solusi |
| --- | --- | --- |
| Semua user mendapat 403 `IP_NOT_ALLOWED` | `APP_TRUST_PROXY` tidak berisi alamat BFF, sehingga semua terlihat ber-IP BFF | Isi `APP_TRUST_PROXY` dengan alamat/subnet BFF |
| Menu publik website kosong | IP server Next.js belum ada di master | Tambahkan ke `IP_WHITELIST_MASTER`, restart backend |
| Aplikasi gagal start, pesan `is required in production` pada `IP_WHITELIST_MASTER` | Master kosong di production | Isi master, atau matikan whitelist jika sudah ada allow-list di firewall |
| Entri baru belum berlaku | Redis tidak tersedia | Tunggu maksimal 60 detik (muat ulang berkala), periksa Redis |
| Admin terkunci | Entri database terhapus dan IP admin tidak ada di master | Akses dari jaringan master, atau tambahkan IP admin ke `IP_WHITELIST_MASTER` dan restart |
