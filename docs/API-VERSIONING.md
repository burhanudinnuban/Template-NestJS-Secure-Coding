# Versioning API & Deploy Tanpa Merusak Production

Tujuan: **deployment baru tidak boleh membuat aplikasi yang sudah berjalan gagal**. Ini mencakup
frontend versi lama yang masih terbuka di browser user, aplikasi lain yang memanggil API, dan
backend versi lama yang masih melayani request selama rolling deploy.

Ada tiga pengaman. Semuanya berjalan otomatis di `npm test` dan CI:

| Pengaman | Mencegah | Perintah |
| --- | --- | --- |
| **Versi API** di URL (`/api/v1`, `/api/v2`) | Perubahan endpoint mematahkan klien lama | `@Version()`, `@Deprecated()` |
| **Kontrak API** (`api-contract/openapi.json`) | Breaking change lolos tanpa disadari | `npm run api:contract` |
| **Cek keamanan migration** | Perubahan tabel/kolom mematahkan versi aplikasi yang sedang berjalan | `npm run migration:check` |

## 1. Kapan perlu versi API baru?

Versi baru **hanya** dibuat untuk *breaking change*. Perubahan lain cukup di versi yang sekarang.

| Aman (tetap di v1) | Breaking (wajib versi baru) |
| --- | --- |
| Endpoint baru | Endpoint atau method dihapus / diganti path-nya |
| Field **opsional** baru di request | Field request baru yang **wajib**, atau field yang tadinya opsional menjadi wajib |
| Field baru di response | Field dihapus atau di-rename (request **maupun** response) |
| Nilai enum baru di request | Tipe field berubah (`string` → `number`, objek → array) |
| Perbaikan bug yang tidak mengubah bentuk data | Field response bisa bernilai `null` padahal sebelumnya tidak, atau tidak selalu ada |
| Teks dokumentasi Swagger | Nilai enum di request tidak diterima lagi; `null` tidak diterima lagi |
| | Kode status sukses berubah (mis. `200` → `201`); endpoint publik menjadi wajib login |
| | Arti field berubah walau tipenya sama (mis. `amount` dari rupiah menjadi ribuan rupiah) |

> **Menghapus field dari DTO request juga breaking.** Validasi memakai `forbidNonWhitelisted`, jadi
> klien lama yang masih mengirim field itu langsung mendapat `400`. Biarkan field tetap ada (abaikan
> nilainya, tandai `@ApiPropertyOptional({ deprecated: true })`), lalu hapus di versi berikutnya.

Nama kolom database **bukan** bagian dari kontrak API. Response DTO (`fromEntity`) memisahkan
keduanya, jadi kolom boleh di-rename tanpa versi API baru selama DTO tetap mengirim nama field yang
lama (lihat [bagian 4](#4-mengubah-kolom-database-expand--migrate--contract)).

## 2. Membuat versi baru untuk satu endpoint

Versi berlaku **per endpoint**, bukan per aplikasi. Endpoint lain tetap di v1 dan tidak perlu disalin.

**1. Daftarkan versinya** di `src/common/versioning/api-version.ts`:

```ts
export const ApiVersion = {
  V1: '1',
  V2: '2',
} as const;
```

**2. Buat DTO baru** untuk bentuk data yang berubah, mis. `dto/user-response-v2.dto.ts`. DTO v1
jangan diubah.

**3. Tambahkan handler v2 di samping handler v1.** Aturan bisnis tetap satu di service; yang berbeda
hanya pemetaan DTO:

```ts
import { Version } from '@nestjs/common';
import { ApiVersion } from '../../common/versioning/api-version.js';
import { Deprecated } from '../../common/versioning/deprecated.decorator.js';

// v1: tetap bekerja persis seperti sebelumnya, hanya diberi tanda "deprecated"
@Get(':id')
@Version(ApiVersion.V1)
@Deprecated({ since: '2027-01-15', sunset: '2027-07-15', successor: '/api/v2/users/{id}' })
@RequirePermissions(UserPermissions.READ)
@ApiDataResponse(UserResponseDto)
async findOne(@Param('id', ParseUUIDPipe) id: string): Promise<UserResponseDto> {
  return UserResponseDto.fromEntity(await this.usersService.getById(id));
}

// v2: bentuk data baru
@Get(':id')
@Version(ApiVersion.V2)
@RequirePermissions(UserPermissions.READ)
@ApiDataResponse(UserResponseV2Dto)
async findOneV2(@Param('id', ParseUUIDPipe) id: string): Promise<UserResponseV2Dto> {
  return UserResponseV2Dto.fromEntity(await this.usersService.getById(id));
}
```

Handler tanpa `@Version` otomatis v1 (`DEFAULT_API_VERSION`). Kebijakan akses (`@RequirePermissions`,
dll.) wajib dipasang di **setiap** handler, termasuk handler versi baru.

**4. Perbarui kontrak**: `npm run api:contract:update`, lalu commit `api-contract/openapi.json`.

### Apa yang dilakukan `@Deprecated()`?

Endpoint v1 tetap berfungsi. Bedanya, setiap respons membawa header standar, sehingga klien dan
sistem monitoring mereka mendapat peringatan:

```http
Deprecation: @1799971200
Sunset: Thu, 15 Jul 2027 00:00:00 GMT
Link: </api/v2/users/{id}>; rel="successor-version"
```

- Swagger menampilkan endpoint v1 dengan coretan (*deprecated*).
- Setiap pemakaian dicatat di log `ApiDeprecation` → `Deprecated API endpoint called`, maksimal
  sekali per menit per route, berisi pola route (tanpa ID/query) dan request id. Dari log ini terlihat
  kapan v1 sudah tidak dipakai.
- Tanggal yang salah (format salah, `sunset` sebelum `since`) atau `successor` yang bukan path relatif
  membuat aplikasi **gagal start**, bukan gagal saat request.
- Tidak ada yang dimatikan otomatis saat tanggal `sunset` tiba. Handler v1 dihapus di rilis berikutnya,
  setelah log menunjukkan tidak ada lagi trafik dan pemakai API sudah diberi tahu.

## 3. Frontend memakai versi baru

Base path default adalah `NEXT_PUBLIC_API_BASE_PATH` (`/api/v1`). Untuk satu endpoint yang sudah
punya v2, gunakan `apiVersionBase()` di `api.ts` fitur tersebut:

```ts
import { apiVersionBase, http, unwrap } from '@/lib/api';

get: (id: string) =>
  unwrap(
    http.get<ApiSuccessBody<UserV2>>(`/users/${encodeURIComponent(id)}`, {
      baseURL: apiVersionBase(2), // -> /api/v2/users/:id
    }),
  ),
```

BFF meneruskan semua versi tanpa konfigurasi tambahan, termasuk header `Deprecation`, `Sunset`, dan `Link`.

Urutannya: **backend dulu** (v1 dan v2 sama-sama tersedia), **baru** frontend pindah ke v2. Browser
yang masih memuat frontend lama tetap berjalan karena v1 belum dihapus.

## 4. Mengubah kolom database: expand → migrate → contract

Selama rolling deploy, **backend versi lama masih berjalan** saat migration versi baru sudah
dijalankan. Rollback aplikasi juga menjalankan kode lama di atas skema baru. Karena itu `up()` sebuah
migration tidak boleh mematahkan rilis sebelumnya.

### Aturan yang dicek otomatis

`npm test`, `npm run migration:check`, dan `npm run migration:generate` menolak pernyataan berikut di
dalam `up()`:

| Aturan (`id`) | Pernyataan | Alternatif aman |
| --- | --- | --- |
| `drop-table` | `DROP TABLE` | Berhenti memakai tabel di satu rilis, hapus di rilis berikutnya |
| `drop-column` | `DROP COLUMN` | Hapus dari entity di satu rilis, hapus kolomnya di rilis berikutnya |
| `rename` | `RENAME` (tabel/kolom) | Kolom baru → tulis keduanya → backfill → pindah baca → hapus yang lama nanti |
| `alter-column-type` | `ALTER COLUMN … TYPE` | Kolom baru bertipe baru → backfill → pindah → hapus yang lama nanti |
| `set-not-null` | `SET NOT NULL` | Kode selalu mengisi nilai → backfill → `NOT NULL` di rilis berikutnya |
| `add-required-column` | `ADD … NOT NULL` tanpa `DEFAULT` | Tambah sebagai nullable atau dengan `DEFAULT` |
| `truncate` | `TRUNCATE` | `DELETE … WHERE` untuk baris yang memang harus hilang |

`down()` tidak dicek, karena memang berisi kebalikan dari `up()`.

### Contoh: rename `phone` → `phone_number`

| Rilis | Migration | Kode | API |
| --- | --- | --- | --- |
| **1. Expand** | `ADD COLUMN "phone_number" varchar NULL` + `UPDATE … SET "phone_number" = "phone"` | Menulis **kedua** kolom, membaca `phone_number ?? phone` | `phone` (tidak berubah) |
| **2. Migrate** | Backfill ulang baris yang ditulis rilis lama di sela deploy | Hanya memakai `phone_number`; `phone` dihapus dari entity | `phone` tetap, diisi dari `phone_number` di DTO |
| **3. Contract** | `DROP COLUMN "phone"` + komentar izin (lihat di bawah) | — | — |

API tetap mengirim field `phone` sepanjang proses. Jika nama field di API juga ingin diganti,
itu breaking change: buat v2 ([bagian 2](#2-membuat-versi-baru-untuk-satu-endpoint)).

Pola yang sama berlaku untuk kolom wajib baru: tambahkan sebagai nullable/`DEFAULT` → kode selalu
mengisi → backfill → `SET NOT NULL` di rilis berikutnya.

### Langkah "contract" (izin tertulis)

Langkah terakhir yang memang menghapus sesuatu diizinkan dengan komentar di file migration. Komentar
ini wajib berisi alasan minimal 10 karakter, dan reviewer wajib memeriksanya:

```ts
public async up(queryRunner: QueryRunner): Promise<void> {
  // migration-safety-allow: drop-column -- "users.phone" unused since release 1.4 (2027-03-01)
  await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "phone"`);
}
```

`id` aturan yang salah ketik ditolak (`unknown-allow`), jadi izin tidak bisa diam-diam tidak berlaku.

Tips: tabel besar → backfill bertahap (per batch), dan buat index dengan `CREATE INDEX CONCURRENTLY`
di migration terpisah yang memakai `transaction = false`, agar tabel tidak terkunci lama.

## 5. Kontrak API (`api-contract/openapi.json`)

File ini adalah **kontrak yang sedang berjalan di production**. `npm test` membuat dokumen OpenAPI
dari kode (tanpa database/Redis) lalu membandingkannya dengan file ini:

| Hasil | Arti | Yang dilakukan |
| --- | --- | --- |
| Lulus | API tidak berubah | — |
| Gagal: *changed in a backward-compatible way* | Ada perubahan aman (endpoint/field baru) | `npm run api:contract:update` → commit `openapi.json` |
| Gagal: *BREAKING API change(s)* + daftar perubahan | Klien lama akan gagal | Kembalikan perilaku lama, buat versi baru (bagian 2) |

Contoh pesan breaking:

```text
GET /api/v1/users/{id} response 200.data: field "phone" removed
POST /api/v1/users request: new required field "department"
```

Satu-satunya breaking change yang sah adalah **menghapus endpoint lama setelah tanggal sunset**. Untuk itu,
hapus handler-nya lalu jalankan `npm run api:contract:update`. Perintah ini tetap menulis kontrak, tetapi
menampilkan peringatan berisi daftar breaking change. Cantumkan daftar itu di deskripsi PR. Reviewer
wajib memeriksa diff `api-contract/openapi.json` di setiap PR.

## 6. Urutan deploy production

1. Pastikan backup / point-in-time recovery database aktif.
2. **Migration (expand)** sebagai langkah pipeline, sebelum versi baru dijalankan (lihat README → Deploy).
   Backend versi lama tetap berjalan normal di atas skema baru.
3. **Backend** versi baru (rolling update). v1 dan v2 sama-sama tersedia.
4. **Frontend** versi baru.
5. Pantau log `Deprecated API endpoint called`. Setelah sunset dan trafik nol, hapus handler lama
   dan jalankan migration *contract* di **rilis berikutnya**.

**Rollback**: deploy ulang image versi sebelumnya. Skema tetap seperti sekarang, karena perubahan
*expand* kompatibel dengan kode lama. Hindari `migration:revert` di production. `down()` biasanya
menghapus kolom atau tabel, sehingga data yang sudah ditulis ikut hilang. Lebih aman *roll forward*
dengan migration perbaikan.

## 7. Checklist PR

```markdown
- [ ] Tidak ada breaking change di endpoint yang sudah ada (`npm test` lulus tanpa mengubah perilaku lama)
- [ ] Breaking change → endpoint versi baru + `@Deprecated({ since, sunset, successor })` di versi lama
- [ ] `api-contract/openapi.json` diperbarui (`npm run api:contract:update`) dan diff-nya sudah direview
- [ ] Migration hanya *expand* (tambah tabel/kolom nullable/DEFAULT); tidak ada DROP/RENAME/TYPE/NOT NULL
- [ ] Langkah *contract* memakai `migration-safety-allow` dengan alasan, dan kolom/tabelnya sudah tidak dipakai rilis sebelumnya
- [ ] Frontend pindah ke versi baru hanya setelah backend versi baru ter-deploy
```
