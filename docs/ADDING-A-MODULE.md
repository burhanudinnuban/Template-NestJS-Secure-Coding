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
├── work-orders.controller.ts     # GET list/detail (login), POST/PATCH/DELETE (admin)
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

Langkah setelahnya:

1. Sesuaikan entity & DTO dengan kebutuhan domain.
2. `npm run migration:generate -- CreateWorkOrdersTable`, lalu **review SQL**-nya.
3. `npm run migration:run`
4. Lengkapi terjemahan di `src/i18n/id|en/work-orders.json`.
5. Sesuaikan `@Roles` di controller dan tambahkan cek kepemilikan data jika perlu.
6. Tambah unit test untuk aturan bisnis baru → `npm test`.
7. Cek di Swagger: http://localhost:4000/api/docs

## Cara manual

1. Buat folder `src/modules/<nama-plural>/` dengan struktur seperti di atas (contek modul `users`).
2. Entity: turunkan dari `AppBaseEntity` atau `SoftDeletableEntity`; nama kolom `snake_case` via `name:`.
3. DTO input: setiap properti punya decorator validasi + `msg('...')`. DTO output: `static fromEntity()`.
4. Error: buat `<nama>.errors.ts` berisi `AppException` dengan `code` unik dan `messageKey` i18n.
5. Daftarkan modul di `src/modules/index.ts` (di atas marker `// <generator:modules>`).
6. Buat migration, terjemahan, dan test.

## Menambah field ke entity yang sudah ada

1. Tambah `@Column(...)` di entity (tentukan `type`, `length`, `nullable`, `name` snake_case).
2. Tambah ke DTO input (dengan validasi) dan Response DTO jika perlu ditampilkan.
3. `npm run migration:generate -- AddXxxToYyy` → review → `npm run migration:run`.

## Komunikasi dengan modul lain

- Butuh data modul lain secara sinkron → import modulnya dan panggil service yang di-export.
- Ingin bereaksi terhadap kejadian di modul lain → `@OnEvent('nama.event')` (lihat `modules/users/events`).
- Pekerjaan lambat → queue BullMQ (lihat `integrations/notification`).

## Endpoint publik

Default semua endpoint butuh login. Jika memang harus publik:

```ts
@Public() // Alasan: dipanggil oleh sistem X tanpa sesi user; dilindungi signature HMAC
@Post('callback')
```
