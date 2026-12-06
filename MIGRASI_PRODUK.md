# Migrasi Produk PHP ke Express

Bagian pertama dari [daftar induk migrasi seluruh API](MIGRASI_API.md). Setelah Produk selesai, pekerjaan dilanjutkan ke User dan modul berikutnya sesuai daftar induk.

Sumber: `../MgoAll/admin`. Tujuan: `src` di MgoApi.
Status: implementasi Produk dan uji integrasi PHP-Express selesai. Uji langsung dari MgoApp terpasang dan pengalihan production belum dilakukan.

Dokumen ini menjadi checklist kerja bertahap untuk **seluruh bagian produk**, bukan hanya GET produk. Setelah satu tahap dikerjakan, perbarui status dan hasil pengujiannya di sini.

## Batas pekerjaan

- Routing, controller, model, middleware, dan fungsi pendukung untuk seluruh action `ProductController` PHP.
- Termasuk kategori, finishing, stok, varian, harga bertingkat, promo, paket, konversi laser, dan paket gabungan yang dikirim melalui endpoint produk.
- Terjemahkan juga metode model Product yang dipakai bagian lain, supaya implementasi bersama tidak tertinggal.
- Halaman/form Center serta endpoint Order, Finance, Meter, dan modul lain dikerjakan terpisah. Dependensi yang diperlukan endpoint produk tetap termasuk dalam pekerjaan ini.
- Jangan mengganti backend production sebelum autentikasi dan respons MgoApp telah diuji.

## Aturan kompatibilitas

- Format utama tetap `/api/?action=...`; alias REST boleh ditambahkan tanpa mengganti action lama.
- Ikuti method, parameter, upload/form-data/JSON, respons `{success, message, data}`, nilai kosong, dan tipe data yang dipakai MgoApp.
- Endpoint Produk menerima cookie login bertanda tangan PHP, file sesi PHP bila dikonfigurasi, serta JWT. Login/logout dan modul lain masih memiliki checklist migrasi tersendiri.
- Pertahankan aturan akses pengguna/toko, nama satuan lama/baru, harga global, nilai desimal, dan penanda cache.
- Adanya fungsi JavaScript atau route belum berarti sudah diterjemahkan dengan benar.
- Perbedaan/bug sumber harus dicatat; jangan mengubah perilaku diam-diam. Contoh: `getProductByStoreId()` PHP dan Express sama-sama masih memiliki `LIMIT 1`.

## Hasil pengujian

`npm run test:products` lulus: **40 perbandingan langsung PHP-Express pada seluruh 19 action Produk**. Runner menjalankan MariaDB terpisah di direktori sementara dan menggunakan fixture yang sama untuk kedua implementasi. Database development/production tidak digunakan.

Yang dibandingkan: respons lengkap, tipe/nilai data, perubahan database, serta penanda cache. Pemeriksaan tambahan mencakup cookie yang benar-benar dibuat PHP, file sesi PHP, JWT, perpindahan toko, izin, form-data, header notifikasi, skema lama, desimal, dan larangan menghapus finishing yang dipakai arsip. Hasil ini membuktikan kasus fixture yang diuji, bukan semua kemungkinan data production.

Perbedaan yang disengaja:

- Kategori dan mutasi dibatasi ke toko pengguna; akses ID milik toko lain tidak dibiarkan seperti jalur PHP lama.
- Sesi tidak valid mengembalikan HTTP 401; izin mutasi ditolak dengan 403, tanpa redirect HTML.
- Helper lama berbasis `products.type` dan DELETE finishing langsung tidak diteruskan. Penghapusan finishing memakai pemeriksaan referensi dan transaksi.
- `getProductByStoreId()` tetap mempertahankan `LIMIT 1` dari sumber PHP.

## Daftar seluruh endpoint

Centang berarti implementasi dan uji integrasi fixture selesai. Pengalihan production memiliki checklist tersendiri di bawah.
Method berikut adalah target GET untuk pembacaan dan POST untuk perubahan; PHP mendaftarkan action tanpa pembatasan method di Router, sehingga pemanggilan MgoApp juga harus dicek.

| Selesai | Action | Method | Fungsi PHP | Hasil Express |
|---|---|---|---|---|
| [x] | `products` | GET | `index` | Lulus perbandingan PHP-Express |
| [x] | `products_by_category` | GET | `getProductByCategory` | Lulus perbandingan PHP-Express |
| [x] | `pagination_products` | GET | `getProductByPagination` | Lulus perbandingan PHP-Express |
| [x] | `search_order_products` | GET | `searchOrderProducts` | Lulus perbandingan PHP-Express |
| [x] | `categories` | GET | `getCategory` | Lulus perbandingan PHP-Express |
| [x] | `create_product` | POST | `createProduct` | Lulus perbandingan PHP-Express |
| [x] | `update_product` | POST | `updateProduct` | Lulus perbandingan PHP-Express |
| [x] | `delete_product` | POST | `deleteProduct` | Lulus perbandingan PHP-Express |
| [x] | `update_stock_product` | POST | `updateStock` | Lulus perbandingan PHP-Express |
| [x] | `finishings` | GET | `getFinishing` / `getFinishingList` | Lulus perbandingan PHP-Express |
| [x] | `finishing_by_category` | GET | `getFinishingByCategory` | Lulus perbandingan PHP-Express |
| [x] | `create_finishing` | POST | `createFinishing` | Lulus perbandingan PHP-Express |
| [x] | `update_finishing` | POST | `updateFinishing` | Lulus perbandingan PHP-Express |
| [x] | `delete_finishing` | POST | `deleteFinishing` | Lulus perbandingan PHP-Express |
| [x] | `update_stock_finishing` | POST | `updateStockFinishing` | Lulus perbandingan PHP-Express |
| [x] | `product_variants` | GET | `getProductVariants` | Lulus perbandingan PHP-Express |
| [x] | `product_finishing_prices` | GET | `getProductFinishingPrices` | Lulus perbandingan PHP-Express |
| [x] | `product_laser_conversions` | GET | `getProductLaserConversions` | Lulus perbandingan PHP-Express |
| [x] | `product_bundles` | GET | `getProductBundles` | Lulus perbandingan PHP-Express |

## Urutan pengerjaan

### 1. Routing, autentikasi, dan kontrak respons

- [x] Cocokkan `admin/api/routes.php` dan `admin/api/core/{Router,Request,Response,Middleware}.php` dengan Express.
- [x] Cocokkan `admin/middleware/{init_auth,AuthMiddleware}.php`, fungsi sesi/cookie di `admin/functions/helpers.php`, dan alur login/session yang digunakan MgoApp.
- [x] Implementasikan autentikasi kompatibel atau transisi yang tetap menerima klien lama; JWT saja belum menyelesaikan migrasi sesi PHP.
- [x] Cocokkan validasi pengguna database, perpindahan toko, izin ADMIN/MANAGER, respons sesi kedaluwarsa, dan CORS/cookie.
- [x] Verifikasi parser parameter, method, error, penanganan middleware yang menghentikan respons, dan format data kosong.

### 2. Fungsi harga, satuan, stok, dan harga global

- [x] Terjemahkan `admin/functions/productPrices.php`: `productPriceValues`.
- [x] Terjemahkan `admin/functions/productStock.php`: `productStockValue`, `productUnitType`, `finishingUsesLegacyLength`, `tracksStock`, `hasStockTracking`, `stockTrackingSql`, `saveStockTracking`.
- [x] Terjemahkan fungsi desimal/uang dari `admin/functions/money.php` yang diperlukan; jangan kehilangan presisi harga dan stok.
- [x] Lengkapi pembacaan `GlobalProduct` dan `GlobalFinishing`, termasuk fallback skema/harga yang belum tersedia.
- [x] Cocokkan `clientProductUnits` dan `clientFinishingUnits` untuk setiap `unit_schema` yang dipakai aplikasi lama/baru.

### 3. Model Product dan pembacaan katalog

- [x] Cocokkan metode `admin/models/Product.php` yang masih digunakan, termasuk helper stok dan pemakaian bahan. Helper usang yang dibuang dicatat di atas.
- [x] Daftar produk, produk per kategori, kategori, finishing, pencarian berdasarkan ID/nama, dan lookup beberapa ID.
- [x] Pagination, jumlah hasil, filter kategori, pencarian banyak kata, huruf besar/kecil, dan pencarian nilai varian.
- [x] `search_order_products`: minimal pencarian, batas 10 hasil, dan pasangan produk/varian sesuai PHP.
- [x] Fungsi internal controller: `getVariantCounts` dan `addProductDetails`.
- [x] Lengkapi `variant_count`, `price_tiers`, `promotion`, `package_count`, `laser_conversion_count`, dan `has_bundle`.

### 4. Tambah, ubah, hapus, dan stok

- [x] Terjemahkan `requestData` dan `validateProductData`; field dan aturan harga mengikuti PHP terbaru.
- [x] Lengkapi create/update produk dan finishing, termasuk `track_stock`; hentikan ketergantungan pada kolom harga lokal yang sudah ditinggalkan PHP.
- [x] Cocokkan validasi ID, pesan sukses/gagal, dan pembatasan toko pada semua mutasi.
- [x] Cocokkan update stok, serta helper get/reduce/add stok produk dan finishing.
- [x] Cocokkan `getMaterialUsageByIntervalDate`: satuan M/M2, CM/CM2 dan `track_stock`; singkirkan ketergantungan lama `products.type` sesuai PHP.

### 5. Finishing per produk dan penghapusan aman

- [x] Terjemahkan bagian `ProductFinishingController` / model `ProductFinishing` untuk `products.finishing_ids`, fallback skema lama, dan finishing pada item order lama.
- [x] Terjemahkan pembacaan harga finishing global.
- [x] Terjemahkan jalur penghapusan `FinishingMigrationController` / model `FinishingMigration`: pemeriksaan referensi produk, paket, laser, order aktif/arsip, dan kegagalan; transaksi dan rollback mengikuti PHP.
- [x] Pastikan finishing lintas kategori tetap didukung sesuai pengaturan produk.

### 6. Varian, komponen produksi, harga bertingkat, dan promo

- [x] Terjemahkan pembacaan `ProductVariantController` / model `ProductVariant`: pilihan JSON, label, harga, dan komponen.
- [x] Terjemahkan bagian `ProductionComponentController` / model `ProductionComponent` yang menyelesaikan nama komponen saat ini dan fallback data lama.
- [x] Terjemahkan pembacaan `ProductPriceTierController` / model `ProductPriceTier`: aturan produk dan varian, serta pengecekan ketersediaan skema.
- [x] Terjemahkan model `ProductPromotion` dan syarat kelayakan promo; perhatikan pengecualian produk bahan kiloan pada detail katalog.
- [x] Endpoint `product_variants` menyertakan `price_tiers` pada setiap varian.

### 7. Paket produk + finishing dan konversi laser

- [x] Terjemahkan pembacaan `ProductFinishingPriceController` / model `ProductFinishingPrice`, termasuk validitas, ukuran, referensi finishing, dan alias tabel lama.
- [x] Endpoint `product_finishing_prices` tetap menyertakan `active = 1` untuk kompatibilitas aplikasi lama.
- [x] Terjemahkan pembacaan `ProductLaserConversionController` / model `ProductLaserConversion`: beberapa bahan, ukuran opsional, finishing, harga, validitas, dan fallback skema lama.
- [x] Cocokkan filter kategori, label finishing, dan dukungan `laser_product_id` pada data order.

### 8. Paket gabungan

- [x] Terjemahkan `ProductBundleController` / model `ProductBundle` untuk katalog, isi paket, pemilihan varian/laser, jumlah, ukuran, dan kompilasi validitas.
- [x] Pertahankan label isi, status valid/error, aturan produk induk, larangan paket bersarang, dan pembatasan toko.
- [x] Cocokkan `product_bundles` dan penanda `has_bundle` pada pagination.

### 9. Cache dan pengujian akhir

- [x] Cocokkan fungsi terkait produk di `admin/functions/cacheHelpers.php`: lokasi dataset bersama, versi meningkat, penulisan aman, dan error penulisan.
- [x] Cocokkan header penanda notifikasi pada respons PHP jika dipakai MgoApp; jangan membuat polling baru.
- [x] Tiap perubahan hanya memperbarui cache toko/modul yang sesuai.
- [x] Uji PHP dan Express pada salinan database yang sama untuk seluruh 19 action; bandingkan field, tipe, nilai, pesan, dan error.
- [x] Uji pengguna tanpa akses, cookie tidak valid, perpindahan toko, kategori/toko lain, skema lama, hasil kosong, dan penolakan penghapusan tanpa perubahan data.
- [ ] Uji MgoApp yang sudah beredar tanpa perubahan frontend: login, pindah toko, daftar/pencarian, detail katalog, mutasi yang tersedia, dan refresh cache.
- [ ] Setelah uji MgoApp lulus, tentukan pengalihan production. Commit/push hanya ketika diminta.

## Inventaris metode model Product

Gunakan daftar ini untuk memastikan helper yang dipakai modul lain tidak terlewat:

- `createProduct`, `createFinishing`, `updateProduct`, `updateFinishing`.
- `getProductByStoreId`, `getProductById`, `getProductByCategoryId`, `getProductByNameAndStore`.
- `getFinishingByStoreId`, `getFinishingByCategoryId`, `getCategoryByStoreId`, `getOneValue`.
- `deleteProductById`; penghapusan finishing terbaru melalui model migrasi, bukan DELETE langsung di Product.
- `getMaterialUsageByIntervalDate`, `getProductByPlaceholders`.
- `updateStock`, `updateStockFinishing`, `getStockByProductId`, `getFinishingStockByProductId`.
- `reduceStock`, `reduceFinishingStock`, `addStock`, `addFinishingStock`.
- `productSearch`, `countProducts`, `getProductByPagination`.

## Konfigurasi dan cara menguji

Salin `.env.example` menjadi konfigurasi lokal; jangan mengunggah rahasia. Samakan `ENCRYPTION_KEY` dan `BASE_PATH_UPLOAD` dengan PHP. Jika menerima `PHPSESSID`, isi direktori `PHP_SESSION_PATH` dan serializer sesuai PHP server. Endpoint Produk memeriksa ulang pengguna, toko, serta role dari database.

Selama PHP dan Node sama-sama menulis dataset, isi `PHP_CACHE_HELPER` dengan path absolut `admin/functions/cacheHelpers.php` dan `PHP_BINARY` dengan executable PHP. Ini memakai penguncian file yang sama dengan PHP. Setelah semua penulis cache dipindahkan, helper Node dapat digunakan tanpa bridge PHP.

Jalankan `npm run test:products` dari MgoApi. Runner membutuhkan dependensi npm, PHP CLI, dan MariaDB. Default Windows memakai binary XAMPP serta sumber PHP di `../MgoAll/admin`. Lokasi dapat disesuaikan melalui `MGO_TEST_MYSQL_BIN`, `MGO_TEST_PHP`, dan `MGO_PHP_SOURCE`. Runner membuat database terisolasi, menghentikannya setelah pengujian, dan mencetak lokasi artefak untuk pemeriksaan.

## Pekerjaan berikutnya

Modul **User**, **Store**, **Setting**, **Order**, **Payment**, **Finance**, **Report**, **Meter**, **Failure**, **Stok Opname**, **Location**, **Help**, **Tutorial**, **Dataset**, **Auth**, dan **Notification** juga sudah selesai pada tingkat implementasi dan uji integrasi; updater juga sudah diarahkan ke Express. Berikutnya pengujian aplikasi terpasang, sesuai daftar induk. Sebelum pengalihan production, uji MgoApp terpasang dengan login/pindah toko, pencarian/detail katalog, mutasi yang tersedia, serta refresh cache pada server staging. Pengujian Produk ini tidak menggantikan uji frontend terpasang; rincian Auth ada pada daftar induk.
