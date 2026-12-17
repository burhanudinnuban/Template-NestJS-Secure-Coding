# Menambah Modul Baru

## Cara cepat (disarankan): generator

```bash
npm run generate:module -- work-order
# plural tidak beraturan:
npm run generate:module -- category --plural categories
```

Generator membuat modul CRUD lengkap yang sudah memenuhi standar:

```text
src/modules/work-orders/
├── work-orders.module.ts
├── work-orders.permissions.ts    # work-orders.read / create / update / delete
├── work-orders.controller.ts     # tiap endpoint memakai @RequirePermissions(...)
├── work-orders.service.ts        # aturan bisnis + audit log
├── work-orders.repository.ts     # query ber-parameter
├── work-orders.errors.ts
├── work-orders.service.spec.ts
├── entities/work-order.entity.ts
└── dto/ (create, update, query, response)
src/i18n/{id,en}/work-orders.json
```

…dan **otomatis mendaftarkan**:
- modul ke `src/modules/index.ts`
- aksi audit `WORK_ORDER_CREATED/UPDATED/DELETED` ke `audit-action.enum.ts`
- permission modul ke katalog `src/modules/access-control/permission-catalog.ts`
- label permission (id & en) ke `src/i18n/{id,en}/permissions.json`

Langkah setelahnya:

1. Sesuaikan entity & DTO dengan kebutuhan domain.
2. `npm run migration:generate -- CreateWorkOrdersTable`, lalu **review SQL**-nya.
3. `npm run migration:run`
4. Lengkapi terjemahan di `src/i18n/id|en/work-orders.json`.
5. Sesuaikan permission di controller dan tambahkan cek kepemilikan data jika perlu.
6. Tambah unit test untuk aturan bisnis baru → `npm test`.
7. Cek di Swagger: http://localhost:4000/api/docs
8. Login sebagai superadmin di frontend:
   - **Role** → centang permission `work-orders.*` untuk role yang membutuhkan (atau buat role baru).
   - **Menu** → tambah menu dashboard dengan path `/work-orders` dan *permission wajib* `work-orders.read`.

   Tidak perlu deploy ulang untuk dua langkah ini — perubahan berlaku pada request berikutnya.

## Cara manual

> Lebih cepat dengan snippet: buat file dengan nama sesuai pola, lalu ketik `be-module`,
> `be-controller`, `be-service`, `be-entity`, `be-dto`, dan seterusnya, + `Tab`. Import ke luar modul
> memakai alias `#common/…`, `#modules/<nama>/…` (bukan `../../`). Lihat
> [MANUAL-CODING.md](MANUAL-CODING.md).

1. Buat folder `src/modules/<nama-plural>/` dengan struktur seperti di atas (contek modul `users`).
   Buat `<nama>.permissions.ts` lalu daftarkan di `permission-catalog.ts` dan `permissions.json` (id & en);
   unit test `permission-catalog.spec.ts` gagal jika label terjemahannya lupa ditambahkan.
2. Entity: turunkan dari `AppBaseEntity` atau `SoftDeletableEntity`; nama kolom `snake_case` via `name:`.
3. DTO input: setiap properti punya decorator validasi + `msg('...')`. DTO output: `static fromEntity()`.
4. Error: buat `<nama>.errors.ts` berisi `AppException` dengan `code` unik dan `messageKey` i18n.
5. Daftarkan modul di `src/modules/index.ts` (di atas marker `// <generator:modules>`).
6. Buat migration, terjemahan, dan test.

## Menambah field ke entity yang sudah ada

1. Tambah `@Column(...)` di entity (tentukan `type`, `length`, `name` snake_case). Kolom baru di tabel
   yang sudah berisi data harus `nullable: true` atau punya `default`. Kolom `NOT NULL` tanpa default
   ditolak cek migration karena mematahkan versi yang sedang berjalan.
2. Tambah ke DTO input sebagai field **opsional** (dengan validasi) dan ke Response DTO jika perlu
   ditampilkan. Field input baru yang wajib adalah breaking change dan butuh versi API baru.
3. `npm run migration:generate -- AddXxxToYyy` → review SQL-nya (generator juga menjalankan cek
   keamanan migration) → `npm run migration:run`.
4. `npm run api:contract:update` → commit `api-contract/openapi.json`.

Mengganti nama, tipe, atau menghapus kolom/field: ikuti pola **expand → migrate → contract** di
[API-VERSIONING.md](API-VERSIONING.md#4-mengubah-kolom-database-expand--migrate--contract).

## Komunikasi dengan modul lain

- Butuh data modul lain secara sinkron → import modulnya dan panggil service yang di-export.
- Ingin bereaksi terhadap kejadian di modul lain → `@OnEvent('nama.event')` (lihat `modules/users/events`).
- Pekerjaan lambat → queue BullMQ (lihat `integrations/notification`).

## Hak akses endpoint (wajib)

Setiap endpoint **wajib** memilih satu kebijakan akses. Endpoint tanpa kebijakan otomatis
ditolak (403) dan tercatat sebagai error di log — jadi lupa memasang decorator tidak pernah
membuka akses.

| Decorator | Siapa yang boleh |
| --- | --- |
| `@RequirePermissions(P.READ)` | user yang punya **semua** permission yang disebut |
| `@RequireAnyPermission(A, B)` | user yang punya **salah satu** permission |
| `@Authenticated()` | semua user yang login (contoh: profil sendiri, menu navigasi) |
| `@Public()` | siapa saja, tanpa login — wajib diberi komentar alasan |

```ts
@RequirePermissions(WorkOrderPermissions.UPDATE)
@Patch(':id')
update(...) {}

@Public() // Alasan: dipanggil oleh sistem X tanpa sesi user; dilindungi signature HMAC
@Post('callback')
callback(...) {}
```

Permission **tidak pernah** dicek dengan nama role (`if (role === 'admin')`), karena role bisa
dibuat dan diubah superadmin kapan saja. Selalu cek permission.

## Permission baru di modul yang sudah ada

1. Tambah konstanta di `<modul>.permissions.ts` (format `<grup>.<aksi>`, kebab-case).
2. Tambah label di `src/i18n/{id,en}/permissions.json`.
3. Pakai di controller/service. Role `superadmin` otomatis memilikinya; role lain (termasuk `admin`)
   diberi oleh superadmin dari halaman **Role**.
4. Kalau endpoint-nya mengubah **konfigurasi sistem** (keamanan, database, koneksi/API), tambahkan
   permission-nya ke `SUPERADMIN_ONLY_PERMISSIONS` di `permission-catalog.ts` agar tidak bisa diberikan
   ke role lain. Permission untuk flow aplikasi biasa **jangan** dimasukkan ke sana.

Permission yang dihapus dari kode otomatis diabaikan walaupun masih tersimpan di role.
