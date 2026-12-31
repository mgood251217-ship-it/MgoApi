# MgoApi

Backend Node.js/Express untuk MgoApp dan MgoCenter. API memakai database MySQL/MariaDB yang juga digunakan aplikasi PHP. Endpoint lama MgoApp tetap tersedia, sementara MgoCenter memakai route REST di bawah `/api/center`.

## Isi

- [Teknologi dan prasyarat](#teknologi-dan-prasyarat)
- [Menjalankan secara lokal](#menjalankan-secara-lokal)
- [Konfigurasi](#konfigurasi)
- [Kelompok API](#kelompok-api)
- [Database dan migrasi](#database-dan-migrasi)
- [Pengujian](#pengujian)
- [Struktur proyek](#struktur-proyek)
- [Dokumentasi migrasi](#dokumentasi-migrasi)

## Teknologi dan prasyarat

- Node.js `>=20.9.0`
- npm
- MySQL atau MariaDB dengan skema MGO yang sesuai
- PHP CLI hanya untuk beberapa uji perbandingan PHP–Express

## Menjalankan secara lokal

```bash
npm install
cp .env.example .env
```

Isi `.env`, kemudian ekspor nilainya ke environment shell. MgoApi **tidak memuat file `.env` secara otomatis**.

```bash
set -a
. ./.env
set +a
npm run dev
```

Untuk menjalankan tanpa nodemon:

```bash
npm start
```

Server memakai `PORT` (default `5000`) dan mencoba terhubung ke database saat mulai. Periksa log terminal bila koneksi database gagal. Jika root API lokal berada di port default, URL dasarnya `http://localhost:5000/api`.

## Konfigurasi

Gunakan [.env.example](.env.example) sebagai daftar variabel. Nilai rahasia jangan dimasukkan ke Git.

| Variabel | Kegunaan |
| --- | --- |
| `PORT` | Port HTTP Express. Default `5000`. |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASS`, `DB_NAME` | Koneksi MySQL/MariaDB. |
| `JWT_SECRET`, `JWT_EXPIRES_IN` | Penandatanganan dan masa berlaku token. Gunakan secret acak yang kuat dan stabil. |
| `ENCRYPTION_KEY` | Kunci enkripsi yang harus sesuai dengan konfigurasi PHP untuk kompatibilitas data/sesi terkait. |
| `ALLOWED_ORIGINS` | Origin frontend yang diizinkan CORS dan pemeriksaan CSRF. Pisahkan dengan koma; gunakan origin lengkap tanpa slash penutup. |
| `CENTER_ORIGINS` | Origin MgoCenter. Mendukung beberapa origin yang dipisahkan koma. `CENTER_ORIGIN` tetap diterima sebagai fallback. |
| `BASE_PATH_UPLOAD`, `BASE_URL_UPLOAD` | Direktori data/upload yang dapat ditulis dan URL publik upload. Samakan direktori dengan konfigurasi PHP. |
| `BASE_URL` | URL dasar aplikasi bila dibutuhkan oleh helper atau integrasi tertentu. |
| `AUTH_STATE_PATH` | Direktori persisten untuk state pembatasan login. Default-nya di bawah direktori upload. |
| `TRUST_PROXY` | Proxy tepercaya untuk membaca IP klien. Kosong memakai loopback; isi IP/CIDR proxy remote jika hosting menggunakan proxy remote. |
| `RECAPTCHA_SECRET_KEY`, `RECAPTCHA_SITE_KEY` | Validasi reCAPTCHA untuk login web/Center. Secret hanya berada di server. |
| `ABLY_API_KEY`, `ABLY_CHANNEL_PREFIX` | Integrasi notifikasi Ably; key bersifat opsional. |
| `GOOGLE_DRIVE_CLIENT_ID`, `GOOGLE_DRIVE_CLIENT_SECRET`, `GOOGLE_DRIVE_REDIRECT_URI` | OAuth Drive untuk lampiran Maklun. Client secret hanya berada di server. |
| `PHP_SESSION_PATH`, `PHP_SESSION_COOKIE`, `PHP_SESSION_SERIALIZER`, `PHP_SESSION_MAX_AGE` | Kompatibilitas sesi PHP pada jalur yang masih membutuhkannya. |

Origin Tauri bawaan ditambahkan oleh konfigurasi aplikasi. Jangan memakai wildcard untuk origin produksi. Beri proses Node izin tulis ke direktori upload dan `AUTH_STATE_PATH`.

## Kelompok API

### MgoApp: action API lama

Base path: `/api/`. Endpoint dipilih dengan parameter `action`, misalnya:

```text
GET /api/?action=products&store_id=1
```

Kelompok action meliputi autentikasi, pengguna, toko, produk, pesanan, pembayaran, keuangan, laporan, stok, lokasi, notifikasi, bantuan, tutorial, dan data aplikasi lainnya. Method, parameter, autentikasi, serta bentuk respons bergantung pada action. Respons umumnya memakai `{ "success", "message", "data" }`.

Daftar action dan kontrak rinci berada di route files pada `src/routes/` serta dokumen [MIGRASI_API.md](MIGRASI_API.md) dan [MIGRASI_PRODUK.md](MIGRASI_PRODUK.md).

### MgoCenter: REST API

Base path: `/api/center`. Contoh kelompok route:

- `/auth` dan `/permissions`
- `/dashboard`, `/users`, `/stores`, `/orders`, `/payments`, `/finance`
- `/products`, `/product-variants`, `/price-tiers`, `/promotions`, `/package-prices`, `/laser-conversions`, `/product-bundles`
- `/global-products`, `/global-finishings`, `/global-stocks`, `/global-stock-masters`
- `/production`, `/activities`, `/analysis`, `/helpdesk`, `/tutorials`, dan route operasional lain

Selain login, request Center memakai `Authorization: Bearer <token>`. Login Center menghasilkan sesi administrator tersendiri; token MgoApp dan token Center tidak saling menggantikan. Izin dan cakupan toko divalidasi oleh server dari data administrator, bukan dari nilai akses yang dikirim klien.

Respons REST Center memakai envelope JSON `{ "success", "message", "data" }`. Status HTTP digunakan untuk kondisi seperti autentikasi, izin, validasi, dan route yang tidak ditemukan. Daftar endpoint terbaru ada di `src/routes/Center*.js`.

### Google Drive

Route Drive tersedia di `/api/drive` dan `/api/center/drive`. Konfigurasi OAuth server diperlukan untuk menghubungkan Drive. Callback OAuth memakai path `/api/drive/callback` (juga terpasang di `/api/center/drive/callback`).

## Database dan migrasi

Sebagian besar tabel domain berasal dari skema MGO yang sudah digunakan PHP. File SQL dalam `migrations/` menambahkan struktur yang diperlukan API; tinjau dan jalankan sebelum deploy versi yang memerlukannya:

| File | Tabel/fungsi |
| --- | --- |
| `migrations/auth.sql` | Sesi autentikasi dan tiket login desktop MgoApp. |
| `migrations/center-auth.sql` | Sesi administrator MgoCenter. |
| `migrations/order-maklun-files.sql` | Metadata lampiran Maklun dan koneksi OAuth Drive. |
| `migrations/products.sql` | Tabel katalog produk yang digunakan MgoApp dan MgoApi. Jalankan sebelum deploy API bila tabel `products` belum ada. |

Jalankan SQL pada database yang benar sebelum mengaktifkan fitur terkait. Buat backup dan ikuti prosedur perubahan database deployment. Beberapa fitur katalog memiliki SQL tambahan di proyek PHP; petunjuk dan statusnya dicatat dalam [MIGRASI_API.md](MIGRASI_API.md).

## Pengujian

Tidak ada satu perintah `npm test` yang menjalankan semua suite. Script tersedia di `package.json`; jalankan suite yang sesuai dengan perubahan, misalnya:

```bash
npm run test:products
npm run test:center-catalog
npm run test:center-management
npm run test:auth
npm run format:check
```

Sejumlah integration test memerlukan MySQL/MariaDB dan/atau PHP CLI. Suite yang memakai fixture PHP–Express membandingkan respons dan perubahan data pada fixture yang sama. Baca script suite yang akan dijalankan untuk melihat prasyarat khusus dan konfigurasi binary. Pengujian di database lokal/production harus mengikuti prosedur proyek; jangan arahkan fixture uji ke database production.

## Struktur proyek

```text
server.js                  Entry point HTTP
src/app.js                 Middleware dan pemasangan route
src/config/                Konfigurasi environment dan database
src/routes/                Route MgoApp dan MgoCenter
src/controllers/           Handler API
src/models/                Query dan akses data
src/requests/              Validasi serta normalisasi input
src/middleware/            Auth, izin, CSRF, error, dan upload
migrations/                SQL tabel pendukung API
tests/                     Unit, integration, dan perbandingan PHP–Express
```

## Dokumentasi migrasi

- [MIGRASI_API.md](MIGRASI_API.md) — inventaris dan status migrasi API PHP ke Express, termasuk kelompok MgoCenter.
- [MIGRASI_PRODUK.md](MIGRASI_PRODUK.md) — rincian kontrak, perilaku, dan pengujian endpoint produk.
