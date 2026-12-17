# Integrasi Pihak Ketiga

Template memakai pola **Port & Adapter**: kode bisnis hanya bergantung pada *port* (abstract class),
sedangkan detail vendor (URL, autentikasi, format data) ada di *adapter*. Integrasi baru
(ERP/SAP, e-procurement, payment, email/WhatsApp gateway, SSO, dll.) bisa ditambah atau diganti
**tanpa mengubah kode bisnis**, dan setiap integrasi otomatis mewarisi kontrol keamanan & keandalan.

```text
Kode bisnis (modules/*)
     │  inject
     ▼
PORT  <name>.gateway.ts  ◄── diimplementasikan oleh ── ADAPTER http  (vendor sungguhan)
                                                    └─ ADAPTER mock  (offline, default dev/test)
                                                          │
                                                          ▼
                                         ResilientHttpClient (dari HttpClientFactory)
```

## 1. Cara cepat: generator

```bash
npm run generate:integration -- sap-erp              # outbound (aplikasi memanggil vendor)
npm run generate:integration -- sap-erp --webhook    # + inbound (vendor memanggil aplikasi)
```

Hasil di `src/integrations/sap-erp/`:

| File | Isi |
| --- | --- |
| `sap-erp.config.ts` | Variabel env milik integrasi ini, divalidasi saat start (`SAP_ERP_DRIVER=mock\|http`) |
| `sap-erp.gateway.ts` | **Port**: apa yang dibutuhkan aplikasi + tipe data milik kita |
| `sap-erp.schemas.ts` | Skema zod payload vendor (data luar = input tidak tepercaya) |
| `adapters/sap-erp-http.gateway.ts` | Adapter sungguhan: client tangguh + validasi skema respons |
| `adapters/sap-erp-mock.gateway.ts` | Adapter offline untuk development & test (default) |
| `adapters/sap-erp-http.gateway.spec.ts` | Unit test adapter dengan `fetch` palsu |
| `sap-erp.module.ts` | Memilih adapter berdasarkan `SAP_ERP_DRIVER`, meng-export port |
| `sap-erp-webhook.controller.ts` | (`--webhook`) `POST /api/v1/webhooks/sap-erp`, terverifikasi |
| `sap-erp.events.ts` | (`--webhook`) nama event domain yang dipancarkan |

Generator juga **otomatis** mendaftarkan modul di `src/integrations/index.ts` dan menambahkan
variabel ke `.env.example`. Default driver `mock`, jadi aplikasi bisa jalan di development tanpa
konfigurasi vendor. Di production driver `mock` **ditolak saat start** (fail closed), dan id yang dikirim
ke vendor divalidasi dengan pola ketat.

Langkah setelahnya:

1. Sesuaikan `sap-erp.gateway.ts` (kebutuhan aplikasi) dan `sap-erp.schemas.ts` (format vendor).
2. Implementasikan `adapters/sap-erp-http.gateway.ts` sesuai dokumentasi API vendor.
3. Import `SapErpModule` di modul bisnis yang membutuhkan, lalu inject `SapErpGateway`.
4. Production: `SAP_ERP_DRIVER=http`, `SAP_ERP_BASE_URL` (https), `SAP_ERP_API_KEY` dari secret
   manager, dan host vendor ditambahkan ke `OUTBOUND_ALLOWED_HOSTS`.

## 2. Kontrol yang otomatis didapat setiap integrasi

### Outbound (`ResilientHttpClient` via `HttpClientFactory`)

| Kontrol | Default | Melindungi dari |
| --- | --- | --- |
| Timeout per percobaan | 10 detik | request menggantung, thread habis |
| Retry + exponential backoff + jitter | 2 kali, hanya GET/PUT/DELETE atau dengan `idempotencyKey` | gangguan sesaat, tanpa duplikasi transaksi |
| Menghormati `Retry-After` | tunggu ≤ 10 detik, jika lebih lama tidak di-retry | membanjiri vendor yang sedang membatasi |
| Circuit breaker | 5 gagal beruntun → buka 30 detik | antrean macet saat vendor down |
| Validasi skema respons (`schema`) | wajib di adapter hasil generator | data vendor rusak/berbahaya masuk ke sistem |
| Batas ukuran respons | `OUTBOUND_MAX_RESPONSE_BYTES` (5 MiB) | kehabisan memori |
| Proteksi SSRF | path relatif saja, redirect ditolak, kredensial di URL ditolak | memanggil host internal/metadata cloud |
| Allow-list host | `OUTBOUND_ALLOWED_HOSTS` — **wajib di production** | kebocoran data ke host tak dikenal |
| HTTPS | wajib di production | penyadapan |
| Log aman | method, path, status, durasi — tanpa header/body | kebocoran API key & data pribadi |

Jika vendor gagal saat melayani request user, `AllExceptionsFilter` menjawab **503
`INTEGRATION_UNAVAILABLE`** dengan pesan umum (nama vendor dan isi respons tidak pernah dikirim ke klien).

### Inbound webhook (`WebhookVerifier` + `@WebhookEndpoint()`)

Urutan wajib di controller: **verifikasi → validasi body → serahkan async**.

| Kontrol | Detail |
| --- | --- |
| Signature | `HMAC_SHA256(secret, "${timestamp}.${rawBody}")`, dibandingkan constant-time |
| Freshness | `x-webhook-timestamp` harus dalam ±300 detik |
| Anti-replay | request yang sama persis (signature sama) hanya diterima sekali → 409. Header yang tidak ditandatangani tidak pernah dipakai |
| Idempotensi event | `claimEvent()` memakai `id` dari body yang **sudah diverifikasi**: event yang dikirim ulang vendor dijawab 202 tetapi diproses sekali |
| Fail closed | secret belum diset → 503; endpoint tidak menerima apa pun |
| Pesan error samar | alasan penolakan hanya ditulis ke log, klien hanya menerima 401 |
| Validasi payload | skema zod; tidak cocok → 400 |
| Rate limit | 300 request/menit per IP |
| Respons cepat | 202 Accepted; proses lanjutan lewat event (`@OnEvent`) atau queue |

Header yang dikirim vendor:

```text
x-webhook-timestamp: 1767225600
x-webhook-signature: sha256=<hex>        # HMAC_SHA256(secret, "${timestamp}.${rawBody}")

Body wajib berisi id unik event, mis. { "id": "evt_123", "type": "po.created", "data": { ... } }
```

Webhook keluar milik aplikasi (`WebhookNotificationChannel`) memakai skema yang sama: `id` event
berada di dalam body yang ditandatangani dan **tetap sama di setiap retry** (diambil dari id job queue),
sehingga penerima bisa membuang duplikat.

> Endpoint webhook menerima request server-ke-server tanpa header `Origin`, sehingga lolos proteksi
> CSRF tanpa konfigurasi tambahan. Jika vendor mengirim `Origin` asing, tambahkan path webhook ke
> opsi `exclude` di `app.enableCsrfProtection()` (`src/bootstrap/setup-app.ts`).

### Konfigurasi per integrasi (`defineIntegrationConfig`)

- Variabel integrasi **tidak** ditambahkan ke `src/config/env.schema.ts`; masing-masing integrasi punya
  schema sendiri di `<name>.config.ts`.
- Divalidasi saat start (fail fast). Pesan error menyebut nama variabel, **tidak pernah nilainya**:

  ```text
  Invalid integration "sap-erp" configuration:
  ✖ Invalid input: expected string, received undefined  → at SAP_ERP_BASE_URL
  ✖ looks too short for an API key                       → at SAP_ERP_API_KEY
  ```

- Pola `discriminatedUnion` per driver: driver `http` mewajibkan URL & API key, driver `mock` tidak.

### Monitoring

`GET /api/v1/integrations/status` (khusus superadmin, permission `integrations.read`) menampilkan status setiap koneksi keluar:

```json
[{ "name": "sap-erp", "host": "erp.example.com", "circuit": "CLOSED", "consecutiveFailures": 0,
   "lastSuccessAt": "2026-12-14T08:00:00.000Z", "lastFailureAt": null, "lastError": null }]
```

## 3. Kapan memakai queue?

Gunakan queue (BullMQ) jika panggilan ke pihak ketiga:

- tidak harus selesai sebelum respons dikirim ke user (notifikasi, sinkronisasi, laporan);
- lambat atau sering gagal (butuh retry yang tahan restart);
- harus dibatasi laju/konkurensinya (`@Processor(QUEUE, { concurrency: 5 })`).

Contoh lengkap: `src/integrations/notification/` (service → queue → processor → channel).

```ts
imports: [BullModule.registerQueue({ name: 'sap-sync' })]
// producer — jobId membuat job idempotent (job yang sama tidak masuk dua kali)
await this.queue.add('sync-po', { poNumber }, { jobId: `po:${poNumber}` });
// consumer
@Processor('sap-sync')
export class SapSyncProcessor extends WorkerHost {
  async process(job: Job<{ poNumber: string }>) { await this.gateway.syncPurchaseOrder(job.data.poNumber); }
}
```

## 4. Checklist review integrasi baru

```markdown
- [ ] Kode bisnis hanya meng-inject port (`XxxGateway`), tidak pernah adapter/SDK vendor
- [ ] Setiap respons vendor divalidasi dengan skema zod (panjang string dibatasi)
- [ ] Path parameter di-encode (`encodeURIComponent`)
- [ ] POST/PATCH yang di-retry memakai `idempotencyKey`
- [ ] Rahasia (API key, webhook secret) hanya dari env/secret manager; tidak ada di log
- [ ] Host vendor masuk `OUTBOUND_ALLOWED_HOSTS`; URL production memakai https
- [ ] Webhook: verifikasi dulu, validasi body, lalu proses async; secret minimal 32 karakter
- [ ] Ada test untuk adapter (sukses, respons tidak valid) dan, jika ada, webhook
- [ ] Driver `mock` dipakai di development/test, `http` di production
```

## 5. SSO / Identity Provider (contoh pengembangan)

Untuk SSO perusahaan (OIDC/SAML, mis. Azure AD/Keycloak), tambahkan strategi login baru di modul
`auth` yang memvalidasi token IdP, lalu **tetap** membuat sesi lewat `SessionService.create()`
supaya cookie, pencabutan sesi, dan audit log tetap seragam.
