# Coding Manual Cepat — Backend

Ringkasan untuk menulis kode dengan tangan secara cepat dan seragam: **file ditaruh di mana, diberi
nama apa, dan cara membuatnya dalam hitungan detik.** Semua alat di bawah sudah tersedia saat folder
dibuka di VS Code. Tidak ada yang perlu dipasang selain ekstensi yang direkomendasikan.

## 1. Pilih jalur tercepat

| Mau membuat | Cara tercepat |
| --- | --- |
| Modul CRUD lengkap (API + tabel) | `Ctrl+Shift+P` → **Tasks: Run Task** → **Backend: buat modul CRUD baru**, atau `npm run generate:module -- work-order` |
| Integrasi pihak ketiga | Task **Backend: buat integrasi pihak ketiga** (`npm run generate:integration -- sap-erp`) |
| Migration dari perubahan entity | Task **Backend: buat migration dari perubahan entity** |
| Satu file baru di modul yang sudah ada (DTO, entity, listener, ...) | Buat file dengan **nama sesuai pola** (bagian 3), ketik prefix snippet di file kosong, lalu `Tab` |
| Field DTO, kolom entity, endpoint, error baru | Ketik snippet di dalam class (bagian 4) |
| Menjalankan semua pengecekan | Task **Backend: cek semua** (`npm run check`) |

## 2. Peta folder: taruh di mana?

```text
src/
├── modules/<nama-jamak>/          ← fitur bisnis, satu folder per modul
│   ├── <jamak>.module.ts            daftar komponen modul
│   ├── <jamak>.controller.ts        HTTP: route, permission, Swagger (tipis)
│   ├── <jamak>.service.ts           aturan bisnis (tanpa HTTP, tanpa SQL)
│   ├── <jamak>.repository.ts        satu-satunya tempat query database
│   ├── <jamak>.errors.ts            daftar error modul (kode + kunci i18n)
│   ├── <jamak>.permissions.ts       kode permission modul
│   ├── <jamak>.service.spec.ts      unit test, di samping file yang dites
│   ├── dto/                         bentuk data masuk & keluar API
│   └── entities/                    tabel database
├── common/                         ← dipakai BANYAK modul: decorator, DTO dasar, validasi, error
├── config/                         ← variabel environment (divalidasi saat start)
├── infrastructure/                 ← database, Redis, storage, queue, logger, HTTP client
├── integrations/<nama>/            ← sistem pihak ketiga (port/adapter)
└── i18n/{id,en}/<modul>.json       ← teks pesan & error
```

Aturan sederhana: kode yang hanya dipakai satu modul tinggal di folder modul itu. Kode yang dipakai dua
modul atau lebih pindah ke `common/`.

## 3. Pola nama file (nama file menentukan nama class)

| File | Isi | Snippet |
| --- | --- | --- |
| `work-orders.module.ts` | `WorkOrdersModule` | `be-module` |
| `work-orders.controller.ts` | `WorkOrdersController` | `be-controller` |
| `work-orders.service.ts` | `WorkOrdersService` | `be-service` |
| `work-orders.repository.ts` | `WorkOrdersRepository` | `be-repository` |
| `work-orders.errors.ts` | `WorkOrderErrors` | `be-errors` |
| `work-orders.permissions.ts` | `WorkOrderPermissions` | `be-permissions` |
| `entities/work-order.entity.ts` | `WorkOrder` (tabel `work_orders`) | `be-entity` |
| `dto/create-work-order.dto.ts` | `CreateWorkOrderDto` | `be-dto` |
| `dto/query-work-orders.dto.ts` | `QueryWorkOrdersDto` (paging + cari) | `be-dto-query` |
| `dto/work-order-response.dto.ts` | `WorkOrderResponseDto` + `fromEntity()` | `be-dto-response` |
| `work-order-audit.listener.ts` | `WorkOrderAuditListener` (`@OnEvent`) | `be-listener` |
| `work-orders.service.spec.ts` | test `WorkOrdersService` | `be-spec` |

Modul memakai bentuk **jamak** (`work-orders`), entity dan DTO satu baris data memakai bentuk **tunggal**
(`work-order`). Semua nama file `kebab-case`.

## 4. Snippet: ketik prefix lalu `Tab`

**Snippet file.** Buat filenya dulu dengan nama yang benar, lalu ketik prefix di file kosong. Nama class,
import, nama tabel, dan kode error diambil dari nama file. Tekan `Tab` untuk pindah ke isian berikutnya.
Isian yang sama ikut berubah bersamaan; misalnya nama entity cukup diketik sekali.

**Snippet di dalam class:**

| Prefix | Hasil |
| --- | --- |
| `be-get`, `be-post`, `be-patch`, `be-delete` | Endpoint lengkap dengan `@RequirePermissions`, Swagger, `ParseUUIDPipe`, audit meta |
| `be-prop-string`, `be-prop-optional` | Field DTO teks (trim + batas panjang) wajib / opsional |
| `be-prop-int`, `be-prop-bool`, `be-prop-uuid`, `be-prop-enum`, `be-prop-email` | Field DTO lain, dengan validasi + pesan terjemahan |
| `be-col-string`, `be-col-text`, `be-col-int`, `be-col-decimal`, `be-col-bool`, `be-col-uuid`, `be-col-date`, `be-col-enum` | Kolom entity, nama kolom `snake_case` otomatis (`dueAt` → `due_at`) |
| `be-error` | Satu error baru di `<modul>.errors.ts` (kode `UPPER_SNAKE` otomatis) |
| `be-audit` | Pencatatan audit trail |

Import yang belum ada: arahkan kursor ke nama yang bergaris merah, tekan `Ctrl+.`, lalu pilih
**Add all missing imports**.

Setiap snippet diuji dengan cara dikembangkan menjadi file sungguhan, lalu dicek dengan `tsc`, ESLint,
dan test. Daftar lengkapnya ada di `.vscode/backend.code-snippets`.

## 5. Import: pakai alias, bukan `../../`

| Alias | Menunjuk ke | Contoh |
| --- | --- | --- |
| `#common/…` | `src/common` | `import { msg } from '#common/validation/validation-message.js';` |
| `#config/…` | `src/config` | `import { envFields } from '#config/env.schema.js';` |
| `#infrastructure/…` | `src/infrastructure` | `import { StorageService } from '#infrastructure/storage/storage.service.js';` |
| `#modules/<nama>/…` | modul lain | `import { AuditService } from '#modules/audit/audit.service.js';` |
| `#integrations/…` | `src/integrations` | `import { defineIntegrationConfig } from '#integrations/shared/integration-config.js';` |

- **Di dalam modul yang sama** tetap memakai path relatif: `./dto/create-work-order.dto.js`,
  `../entities/work-order.entity.js`.
- **Ke luar modul** memakai alias. Auto-import VS Code (`Ctrl+Space`, `Ctrl+.`) sudah memilih bentuk ini
  sendiri. ESLint menandai import yang naik dua folder atau lebih (`../../`).
- Akhiran `.js` tetap wajib (proyek ESM). Auto-import menambahkannya otomatis.
- Memindahkan atau mengganti nama file di explorer VS Code memperbarui semua import ke file itu.

Cara kerjanya, untuk maintainer:

- Field `"imports"` di `package.json` memetakan `#*` ke `./src/*` (kondisi `source`) dan ke `./dist/*`
  (default).
- TypeScript membaca `src/` lewat `customConditions` di `tsconfig.json`. Vitest membaca `src/` lewat
  `ssr.resolve.conditions` di `vitest.config*.ts`.
- Node.js saat runtime, termasuk di Docker, membaca `dist/`. Ini fitur bawaan Node, tanpa library
  tambahan dan tanpa langkah build ekstra.
- Membuat file konfigurasi Vitest baru? Salin blok `ssr.resolve.conditions`. Tanpa blok itu, test
  memuat salinan lama dari `dist/`.

## 6. Shortcut VS Code yang paling menghemat waktu

| Tombol | Fungsi |
| --- | --- |
| `Ctrl+P`, ketik `orders.serv` | Buka file dengan cepat |
| `Ctrl+Shift+O` / `Ctrl+T` | Lompat ke method/class di file ini / di seluruh proyek |
| `F12` / `Alt+F12` / `Shift+F12` | Ke definisi / intip definisi / siapa saja yang memakai |
| `F2` | Ganti nama variabel/class di semua file |
| `Ctrl+.` | Quick fix: tambah import, implementasi interface, perbaikan ESLint |
| `Ctrl+Space` | Saran isian, termasuk snippet |
| `Ctrl+Shift+P` → **Tasks: Run Task** | Generator modul/integrasi/migration, cek semua |
| `Ctrl+Shift+M` | Daftar semua error dan peringatan |
| Simpan (`Ctrl+S`) | ESLint memperbaiki otomatis lalu Prettier merapikan |

Explorer sudah dirapikan: file test, lockfile, dan file konfigurasi terlipat di bawah file utamanya (klik
panah ▸). Folder `dist` dan `coverage` disembunyikan dari explorer.

## 7. Checklist modul yang dibuat manual

Generator mengerjakan semua langkah ini otomatis. Jika membuat modul dengan tangan:

1. File modul dengan snippet `be-module`, `be-controller`, `be-service`, `be-repository`, `be-entity`,
   `be-dto`, `be-dto-query`, `be-dto-response`, `be-errors`, `be-permissions`.
2. Daftarkan modul di `src/modules/index.ts` dan permission di
   `src/modules/access-control/permission-catalog.ts`.
3. Teks: `src/i18n/{id,en}/<modul>.json` dan label permission di `permissions.json`.
4. `npm run migration:generate -- CreateWorkOrdersTable` → review SQL → `npm run migration:run`.
5. Test (`be-spec`) → `npm run check`.

Detail lain: [ADDING-A-MODULE.md](ADDING-A-MODULE.md).
