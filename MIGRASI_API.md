# Daftar Tugas Migrasi Seluruh API PHP ke Express

## Migrasi Center ke Express

Tujuan: Center dan MgoApp memakai satu server API di MgoApi. Tampilan Center tetap PHP; controller/model/request untuk administrator memakai namespace `center` dan route `/api/center`. API aplikasi `/api/?action=...` tetap tersedia. Pemindahan dilakukan per lima controller seperti sebelumnya; termasuk mengganti query langsung di halaman PHP, bukan hanya menyalin file controller.

| Kelompok | Controller | API Express | Pemanggilan halaman Center |
|---|---|---|---|
| 1 | Auth, AdministratorAccess, Dashboard, LoginActivity, Helpdesk | Selesai | Sudah memakai Express |
| 2 | User, Store, Order, Payment, Finance | Selesai | Sudah memakai Express |
| 3 | Product, Variant, PackagePrice, LaserConversion, Bundle | Implementasi dan pengujian awal selesai | Sudah memakai Express |
| 4 | GlobalProduct, GlobalFinishing, PriceTier, Promotion, ProductHistory | Implementasi dan pengujian lokal selesai | Sudah memakai Express |
| 5 | GlobalStock, GlobalStockMaster, GlobalStockMigration, Activity, Maklun | Implementasi dan pengujian lokal selesai | Sudah memakai Express |
| 6 | Production, Tutorial, Analysis, BranchCheck, ChecklistMaster | Implementasi dan pengujian lokal selesai | Sudah memakai Express |

Sesi Center memakai Bearer JWT dengan audience `mgo-center`, berlaku 8 jam dan terdaftar pada `mgo_center_sessions`. Token user MgoApp tidak diterima di Center dan sebaliknya. Role ADMIN pada `users` tidak menjadikannya administrator Center. Identitas dan access administrator diambil ulang dari database setiap request; ganti password/hapus administrator membatalkan sesi. Logout hanya mencabut sesi pemanggil. Izin tindakan dan cakupan toko mengikuti administrator_permissions/access yang sudah ada, termasuk perilaku izin belum diatur; akun ALL tidak dapat dibatasi melalui endpoint izin.

Endpoint kelompok 1 (semua JSON success/message/data):

- `POST /api/center/auth/login`: usernames, password, g-recaptcha-response. Mengembalikan token dan identitas administrator. reCAPTCHA browser tetap wajib di luar localhost, termasuk ketika X-Client-Type mengaku desktop; hostname reCAPTCHA harus sesuai salah satu `CENTER_ORIGINS`. `CENTER_ORIGIN` lama tetap dipakai sebagai fallback. Login dibatasi ukuran field/body dan percobaan IP/akun sebelum query.
- `GET /api/center/auth/session`, `POST /api/center/auth/logout`.
- `GET /api/center/permissions`: izin administrator pemanggil.
- `GET /api/center/administrator-access?administrator_id=...`, `POST /api/center/administrator-access`: hanya ALL; body penyimpanan administrator_id dan array permissions. Perubahan disimpan dalam transaksi.
- `GET /api/center/dashboard`: ringkasan dan lokasi seperti controller PHP saat ini.
- `GET /api/center/login-activity`: hanya ALL; start_date, end_date, store_id, source, page, dengan 50 baris per halaman.
- `GET /api/center/helpdesk`, `POST /api/center/helpdesk/:id/answer`, `POST /api/center/helpdesk/:id/status`: administrator aktif. Status mengikuti SENT/OPEN/PROCESS/REJECT/ACCEPT/FINISHED. Tiket tidak ditemukan mengembalikan 404.

Sebelum menguji endpoint ini di hosting: jalankan `migrations/center-auth.sql` pada database MGO, set `CENTER_ORIGINS` ke daftar origin Center yang sebenarnya (dipisahkan koma) atau gunakan `CENTER_ORIGIN` lama, deploy dan restart Express. Tabel administrator_permissions yang sudah dipakai PHP tetap digunakan. SQL hanya menambahkan tabel sesi Center; tidak mengubah pengguna/toko atau sesi PHP/MgoApp. Token administrator disimpan di sesi PHP sisi server, bukan query URL/localStorage. Kelompok 1 sudah memakai adapter HTTP Express; controller PHP kelompok lain masih digunakan dan belum boleh dihapus.

Validasi `npm run test:center`: 47 pemeriksaan memakai MariaDB sementara, termasuk kontrak Dashboard, aktivitas login, tiket dan definisi/izin melalui adapter PHP; pemisahan token user/Center, sesi terdaftar, logout, CSRF, batas body, hak ALL, cakupan cabang, izin berubah tanpa login ulang dan pembatalan sesi saat password/akun berubah. `test:auth` 15 alur MgoApp, `test:auth-requests`, `test:csrf`, `test:requests` dan pemeriksaan format juga lulus. Database production tidak diubah. Tahap ini belum menyatakan seluruh Center bermigrasi atau siap dialihkan.


Endpoint kelompok 2, dengan Bearer sesi Center yang sama:

- User: `GET/POST /api/center/users`, `POST /users/:id/update`, `/delete`, `/restore`, `/move`, serta `POST /users/migrate`. Migrasi memakai source_user_id, target_user_id, store_id dan hanya mengganti orders.user_id pada cabang yang diizinkan. Upload foto memakai field picture.
- Store: `GET/POST /api/center/stores`, `POST /stores/:storeId/update`, `/desktop-login`, `/users/:id/desktop-login`, serta `POST /stores/copy-catalog`. Impor menerima source_store_id, target_store_id, confirmed='1' dan password administrator. Toko tujuan harus kosong; kategori, produk, finishing, pengaturan finishing per produk, varian/komponen produksi, paket, tingkatan, konversi laser, hubungan global dan bundle dipetakan ke ID tujuan dalam satu transaksi. Stok mengikuti sumber seperti impor katalog PHP saat ini. Tiket desktop sekali pakai berlaku 120 detik dan dipakai endpoint desktop_login MgoApp yang sudah ada.
- Order: `GET /api/center/orders`; detail `GET /stores/:storeId/orders/:orderId`, catatan GET/POST dengan akhiran `/note`, serta POST `/delete`, `/clear`, `/items`. Edit/hapus item melalui `/stores/:storeId/order-items/:id/update` atau `/delete`. POST `/stores/:storeId/order-price` untuk preview, `/orders/:orderId/discount/delete` dan `/orders/:orderId/maklun`. Maklun memakai store_id di body sebagai toko tujuan, sedangkan cabang asal berasal dari URL. Perhitungan varian/paket/konversi/promo/tingkatan memakai OrderItemController Express yang sudah diuji. Menghapus order mengarsipkan detail varian/paket/laser; schema arsip tidak lengkap membatalkan seluruh transaksi.
- Payment: `GET /api/center/payments`, `POST /stores/:storeId/payments`, `/payments/:id/update`, `/payments/:id/delete`. Create memakai order_id, nominal/payment_method atau lunas_method; update memakai nominal, payment_method, tanggal/date dan keterangan; delete menerima keterangan_hapus. Nominal menggunakan cents/desimal dan pelunasan bersamaan dikunci per toko agar tidak tercatat dua kali.
- Finance: `GET /api/center/finance`; POST `/stores/:storeId/expenditures/:id/update` atau `/delete`, serta `/income/:id/update` atau `/delete`. Update memakai nominal, information, date, keterangan, dan expenditure_category_id untuk pengeluaran. Kategori 0 tetap Lainnya.

Path singkat di atas semuanya di bawah `/api/center`. Data dikirim sebagai JSON atau form URLencoded; upload gambar memakai multipart yang dibatasi. Daftar order/payment/finance memakai store_id, start_date, end_date, search, page dan limit sesuai kebutuhan halaman. Cabang pada URL dan pada data yang tersimpan diperiksa di server; access/role/store dari body bukan bukti kewenangan. User dan dropdown manager untuk administrator non-ALL dibatasi ke cabang yang dikelolanya, memperketat query daftar PHP yang sebelumnya belum membatasi cabang.

Perbedaan perbaikan yang disengaja: edit/hapus pembayaran menghitung ulang tanggal lama, tanggal baru dan hari ini, bukan hanya hari ini seperti Center PHP sebelumnya. Menghapus order yang memiliki pembayaran juga memperbarui rekap tanggal terkait. Rumus refreshFinance tetap memakai fungsi Express yang sudah dibandingkan dengan PHP. Pencatatan aktivitas master-ID dan notifikasi berada dalam transaksi yang sama; jika gagal, perubahan dibatalkan. Hasil mutasi sukses membawa cache_updated; kegagalan cache setelah commit tidak dilaporkan sebagai kegagalan penyimpanan agar pengguna tidak mengirim ulang perubahan. Kosongkan item juga memperbarui cache produk/finishing setelah stok dikembalikan. Upload gambar baru memakai folder upload Express yang sama dengan MgoApp.

Validasi kelompok 2: `npm run test:center-management` lulus 53 pemeriksaan pada database/folder sementara: perbandingan data User/Store/Order/Payment/Finance dengan PHP, CRUD/migrasi user, tiket desktop dan replay, stok item/clear, arsip dan rollback saat schema tidak lengkap, pembayaran bersamaan, rollback saat audit gagal, rekap tanggal, notifikasi/aktivitas, impor katalog beserta mapping finishing/varian/laser/komponen/bundle, rollback relasi sumber rusak, pencegahan impor ulang dan izin cabang. `test:center` 47 pemeriksaan tahap pertama, `test:auth` 15 alur MgoApp dan pemeriksaan format tetap lulus. Tidak ada SQL baru tahap ini; tabel sesi dari tahap pertama, skema arsip dan skema aktivitas yang sudah dipakai Center tetap diperlukan. Halaman PHP dan form-nya belum dialihkan, sehingga perilaku Center production belum berubah.


Endpoint kelompok 3, di bawah `/api/center` dan memakai sesi/izin Center yang sama:

- Daftar: `GET /products`, `/product-variants`, `/package-prices`, `/laser-conversions`, `/product-bundles`. Pilih cabang dengan `store_id`; daftar produk menerima `category_id`, `search`, `page`, `limit` (maksimal 1.000). Pencarian mencocokkan kata pada nama produk atau nilai satu kombinasi varian tanpa membedakan kapital. Halaman varian menerima `product_id` dan `variant_id`.
- Dropdown ringan: `GET /stores/:storeId/categories`, `/products?category_id=...`, `/finishings?product_id=...&order_item_id=...` (atau category_id), `/products/:id/variants`, `/package-prices/rules?category_id=...`, `/laser-conversions/rules?category_id=...`. Respons langsung berupa array data; tidak memuat seluruh payload halaman. Cabang mengikuti URL; kategori/produk harus milik cabang itu. Aturan paket menyertakan active=1 untuk kompatibilitas form lama. Pemilihan finishing per produk tetap menyertakan finishing lama item order jika masih diperlukan.
- Produk/kategori/finishing: POST `/stores/:storeId/categories`, `/categories/:id/delete`, `/products`, `/products/:id/update`, `/products/:id/delete`, `/finishings`, `/finishings/:id/update`, `/finishings/:id/delete`. Field dasar: name, category_id, price, stock, unit_type, track_stock. Produk baru mencatat administrator di product_creation_logs dan notifikasi dalam transaksi yang sama.
- Aksi banyak: POST `/stores/:storeId/products/bulk-category` (product_ids, category_id), `/products/bulk-delete` (product_ids). Penghapusan melewati produk yang masih mempunyai item order, sedangkan pilihan cabang/ID yang tidak valid membatalkan seluruh transaksi.
- Finishing produk: POST `/stores/:storeId/products/:id/finishings` dengan finishing_ids; boleh kosong dan lintas kategori, tetap dari toko yang sama. POST `/stores/:storeId/finishings/migrate` memakai source_finishing_id dan target_finishing_id. Referensi order/arsip/kegagalan, paket, konversi, snapshot stok serta pengaturan produk dialihkan. Satuan harus sesuai; stok tujuan dan nominal nota tidak diubah, finishing asal tetap tersedia sampai dihapus terpisah. Benturan aturan menggagalkan transaksi.
- Migrasi produk: POST `/stores/:storeId/products/migrate` dengan source_product_ids atau source_product_id, target_product_id, target_variant_id, target_finishing_ids (opsional), delete_source_products ('0'/'1'). source_variant_id untuk satu varian asal; source_variant_ids memetakan ID produk asal ke varian tujuan saat migrasi banyak produk. Harga/unit, amount, diskon dan quantity item tetap; snapshot dan referensi produksi disesuaikan. Migrasi varian dapat lintas produk/kategori dan ke produk tanpa varian. Produk biasa tetap harus sekategori. Item paket/laser yang memerlukan perubahan varian/finishing ditolak. Respons menyertakan satu order_id serta jumlah item; cache dan trigger order diperbarui setelah commit.
- Salin: POST `/stores/:storeId/products/copy` (product_ids, target_store_ids), `/finishings/copy` (finishing_ids, target_store_ids). Toko sumber dan seluruh tujuan diperiksa dan dikunci berurutan dalam satu transaksi. Produk baru berstok 0; produk/varian yang sudah ada dipertahankan. Varian, komponen, tingkatan varian, hubungan global, finishing produk baru, konversi laser beserta bahan dan bundle beserta isi/pemetaan ID ikut disalin mengikuti fitur salin pilihan PHP. Ini berbeda dari impor seluruh katalog pada kelompok 2: penyalinan pilihan tidak menambahkan aturan paket produk+finishing, tingkatan produk dasar, atau promo yang memang tidak disalin oleh fungsi pilihan PHP.
- Varian: POST `/stores/:storeId/product-variants` dengan product_id, variant_id (0 untuk baru), command save/delete/configure_options. Penyimpanan memakai option_name/option_value, price, component_name/component_quantity dan component_row_id untuk baris lama. Input nama/opsi dikapitalisasi; nama meteran yang sama memakai master yang sama. configure_options memakai options_version dari daftar, group_original, option_name dan option_value sebagai nilai awal jenis baru; versi usang/kombinasi ganda ditolak. POST `/stores/:storeId/production-components` menerima component_id dan name; rename/merge juga mengalihkan komponen snapshot lama tanpa mengubah harga nota.
- Harga paket: POST `/stores/:storeId/package-prices`, command add/update/update_price/delete, id, product_id, finishing_id, panjang, lebar, price sesuai aksi. Finishing lintas kategori diperbolehkan dan otomatis dihubungkan ke produk. Ukuran wajib untuk INDOOR/OUTDOOR, opsional LASER A3; LASER tetap per pcs. Hapus aturan tidak menghapus penanda paket pada nota lama.
- Konversi: POST `/stores/:storeId/laser-conversions`, command save/delete, id, product_id, laser_product_id, product_quantity, print_quantity, size, finishing_ids, price. Produk Aneka Cetak, bahan LASER A3 dan finishing diperiksa. Rumus aplikasi yang sudah ada tetap `ceil(quantity ? print_quantity / product_quantity)`.
- Bundle: POST `/stores/:storeId/product-bundles` (product_id, price, items) dan `/product-bundles/:id/delete`. Induk harus PELENGKAP PCS tanpa Kelola stok/varian sendiri; 2?30 isi diperiksa memakai compiler bundle aplikasi. Hapus hanya definisi dan isinya, produk induk/nota lama tetap ada.
- Cache: POST `/stores/:storeId/products/refresh-cache`; untuk seluruh cabang POST `/products/refresh-cache` dengan scope all, khusus akses ALL. Kegagalan cache setelah commit tetap dilaporkan lewat cache_updated agar penyimpanan tidak dikirim ulang.

Semua path singkat aksi di atas berada di bawah `/stores/:storeId` kecuali disebutkan lain. Mutasi memakai parameter terikat, transaksi, izin tindakan dan pemeriksaan toko; field access/store dari body tidak menentukan hak akses. Tidak ada SQL production baru pada tahap 3; memakai skema produk/varian/paket/laser/bundle, audit dan sesi yang sudah dipakai Center. Tampilan dan query langsung halaman PHP belum dialihkan, sehingga controller PHP production tetap diperlukan.

Validasi kelompok 3: `npm run test:center-catalog` lulus 81 pemeriksaan request pada MariaDB sementara, termasuk pembandingan lima payload controller PHP, CRUD, pilihan/versi varian, rename/merge/link snapshot komponen, migrasi varian ke produk tanpa varian dan ke varian lain, harga nota tetap, paket lintas kategori, rasio laser, bundle, salin ulang tanpa menimpa stok/harga, rollback audit/penyalinan gagal, migrasi snapshot stok finishing serta izin cabang/ALL. Regresi kelompok 1 (47) dan kelompok 2 (53) tetap lulus. Seluruh pengujian memakai database/folder sementara. Pelengkapan endpoint dropdown/aturan diperiksa singkat memakai db_lokal XAMPP yang sudah berjalan: keenam endpoint berhasil membaca data, ID yang tidak tersedia ditolak, API lokal aktif dan menolak request tanpa sesi (401). Pemeriksaan tambahan ini hanya membaca database lokal dan tidak menjalankan ulang seluruh suite.

Endpoint kelompok 4, di bawah `/api/center`:

- `GET/POST /global-products`, `GET /global-products/link-options?store_id=...&product_id=...&global_id=...`: khusus akses ALL. Daftar menerima tab prices/links/import, global_id, global_category, store_id, product_id, local_category dan modal_only. Menyertakan status hubungan, ringkasan jumlah cabang/varian, rentang harga jual varian dan contoh resep produksi. Tab failures lama tetap diarahkan ke prices.
- POST produk global memakai command yang sama dengan PHP: save, prices, failure_prices, variant_sale_prices, add_variant, edit_variant, import_product, link, match, provide_all. ID master memakai global_id. save_scope linked dan linked_fields memilih kolom yang diterapkan ke produk terhubung (name/category/unit_type/track_stock/price); linked_price hanya diperlukan jika harga jual ikut diubah. Jumlah stok tidak disalin.
- Harga dasar maklun/kegagalan memakai maklun_price/failed_price; variant_prices/variant_failure_prices dipetakan dengan ID varian global. Nilai kosong varian berarti mewarisi dasar. variant_sale_prices memakai sale_variant_ids dan variant_sale_prices untuk memperbarui harga jual varian cabang yang benar-benar terhubung.
- Varian global memakai variant_option_names/variant_option_values; edit memakai edit_variant_id dan variant_save_scope global/linked. Jenis pilihan tetap; perubahan yang membuat kombinasi lokal/global ganda dibatalkan. add_to_stores=1 dapat menambahkan varian baru ke cabang memakai provide_new_price/provide_new_recipes.
- import_product mengambil satu produk lokal beserta variannya menjadi master global; sumber otomatis terhubung, harga dasar maklun dan kegagalan dimulai dari 0. link mengatur product_id/store_id/global_id serta variant_links. Mengganti master produk melepas hubungan varian lama. match menerima all_stores=1 untuk pencocokan nama+kategori+satuan di seluruh cabang; hubungan yang sudah ada dipertahankan dan alasan dilewati dikembalikan melalui counts.
- provide_all memakai provide_price, provide_variant_ids, provide_variant_prices dan provide_recipes. Produk baru berstok 0; produk/varian yang sudah ada dihubungkan tanpa menimpa harga atau stoknya. Kombinasi/jenis varian, satuan atau hubungan yang ambigu dilewati dengan counts/issues. Nama meteran disimpan ke master komponen cabang. Riwayat produk baru tetap dicatat seperti Center PHP.
- `GET/POST /global-finishings`: khusus ALL, command save/prices/link/match. Pengaturan nama/kategori/satuan/kelola stok dan penerapan linked_fields mengikuti produk global. Tarif maklun/kegagalan tetap dari master; stok cabang tidak diubah. Match dapat berlaku semua cabang dengan all_stores=1.
- `GET /price-tiers`, `POST /stores/:storeId/price-tiers`: izin save_price_tiers untuk mutasi. Field product_id, product_variant_id (opsional), command save/delete, quantity_above dan price berupa array sejajar. Batas PCS harus bilangan bulat; luas M/CM boleh 4 desimal. Maksimal 500 tingkat; batas ganda ditolak. Hapus juga dapat membersihkan aturan produk/varian yang sudah hilang tanpa menyentuh snapshot nota lama.
- `GET /promotions`, `POST /stores/:storeId/promotions`: izin save_promotion untuk mutasi; product_id, command save/delete, buy_quantity, free_quantity. Berlaku per produk PCS sesuai perhitungan promo aplikasi yang sudah ada; snapshot nota lama tetap dipertahankan.
- `GET /product-history?store_id=...&search=...&page=...`: khusus ALL, riwayat penambahan produk dengan join administrator/produk/toko/kategori dan 25 baris per halaman. Tidak membuat log tambahan untuk edit/hapus produk.

Global memakai transaksi dengan urutan kunci toko lalu katalog; nilai query tetap terikat dan kolom penerapan dibatasi. Respons mutasi menyertakan cache_updated dan counts/updated/issues sesuai aksi. Tidak ada SQL baru; skema global, tingkatan, promo dan product_creation_logs yang sudah dipakai PHP digunakan kembali. Halaman Center PHP belum dialihkan.

Validasi singkat: `npm run test:center-global:local` lulus 21 pemeriksaan memakai db_lokal XAMPP yang sudah tersedia, termasuk baca lima modul, validasi batas bertingkat, promo, hubungan/varian global, penerapan nama saja tanpa menimpa harga, impor sumber dengan harga dasar 0, provision ke cabang lalu pengulangan tanpa duplikasi/penimpaan harga, perubahan pilihan dan harga jual varian terhubung, finishing global serta penolakan akses non-ALL. Mutasi uji dibatalkan dalam satu transaksi (ROLLBACK), cache/realtime tidak dikirim. Tidak menjalankan ulang seluruh suite atau menyiapkan database sementara.

Endpoint kelompok 5, di bawah `/api/center`:

- `GET /global-stocks?store_id=...&month=YYYY-MM&tab=stok|pengiriman&category_id=...&search=...`: laporan tanpa pagination, kelompok per kategori, stok awal/akhir dan M/K harian memakai GlobalStockReportController yang sudah dipakai MgoApp. Menyertakan izin tombol, hubungan Master Stok Opname dan pilihan migrasi. Cakupan toko mengikuti administrator.
- Katalog stok: POST `/stores/:storeId/global-stocks/categories`, `/categories/:id/update`, `/categories/:id/delete`, `/items`, `/items/:id/update`, `/items/:id/delete`. Path singkat setelah yang pertama tetap berada di `/stores/:storeId/global-stocks`. Barang memakai name, category_id, variant, unit_type, price; input size lama tetap diterima. Nilai M pada size lama tetap varian (misalnya MAGENTA), bukan otomatis satuan. Barang terhubung harus dilepas dahulu sebelum satuannya diubah lewat katalog lokal. Hapus kategori juga menghapus barangnya hanya jika seluruh barang bebas riwayat stok/pengiriman. Izin tindakan mengikuti permission Center yang sudah ada.
- `GET /stores/:storeId/global-stocks/export`: CSV master barang. POST `/stores/:storeId/global-stocks/import`, multipart field csv_file (maksimal 5 MB, UTF-8, 20.000 baris). Header baru Nama Kategori/Nama Barang/Varian/Satuan/Harga Dasar dan format lama Ukuran diterima, pemisah koma/titik koma serta kutip CSV didukung. Impor menambah barang/kategori yang belum ada, memperbarui harga positif yang berbeda, mempertahankan stok dan membatalkan seluruh transaksi bila suatu baris tidak valid.
- `POST /stores/:storeId/global-stocks/migrate`: source_ids (1?200 ID unik), target_id, source_count opsional. Satuan harus sama, hubungan master tidak boleh berbeda, dan riwayat lintas pemilik/duplikasi periode yang tidak valid ditolak. Saldo serta mutasi harian digabung per periode memakai BigInt skala 4 desimal, termasuk opening_adjustment agar perubahan stok berikutnya tetap benar. Saldo/riwayat hasil penyimpanan diverifikasi sebelum sumber dihapus; referensi pengiriman dan master dipindahkan, lalu cache cabang terkait diperbarui.
- `GET/POST /global-stock-masters`: khusus ALL. Daftar menerima tab master/links, category_id, store_id (default 5 jika ada), id, local_id dan search; kelompok kategori/nama/varian dipertahankan. Command category menambah kategori master; item membuat/mengubah master dengan name/variant/unit_type/price/category_id. save_scope linked serta linked_fields memilih name/variant/category/unit_type/price yang diterapkan ke cabang tanpa mengubah jumlah stok.
- Command master auto_link mencocokkan kategori/nama/varian/satuan, melewati kandidat ganda atau hubungan yang sudah terisi. link menerima store_id, local_id, master_id (0 melepas), expected_master_id opsional untuk menolak hubungan yang sudah berubah. provide menambahkan satu master ke satu cabang; provide_all dengan master_id dan provide_scope variant/product menambah varian tertentu atau seluruh nama produk ke cabang yang belum terhubung. Barang baru berstok 0; barang lama yang cocok dihubungkan tanpa menimpa harga/stok, duplikat/hubungan lain dilewati. delete menolak master yang masih dipakai barang cabang.
- `GET /activities?store_id=...&start_date=...&end_date=...&page=...&archive_order_id=...`: khusus ALL, aktivitas dan arsip digabung menurut waktu (50 kejadian per halaman). Nama pelanggan/nomor nota diambil dari order aktif atau arsip; judul/pesan dibentuk dari master activity_types dan data perubahan, bukan ditulis ulang ke database. Detail arsip menyertakan item, varian, finishing dan bahan laser dengan pembacaan snapshot yang sama dengan aplikasi.
- `GET /maklun?store_id=...&start_date=...&end_date=...&tab=masuk|keluar&page=...`: maklun masuk/keluar, jumlah, total, deadline dan varian memakai MaklunReportController Express yang sudah ada; 50 baris per halaman dan total dihitung sebelum pagination. `POST /stores/:storeId/maklun` memakai order_id, order_item_id dan store_id sebagai tujuan (0 membatalkan), meneruskan proses penugasan pada kelompok 2 beserta notifikasi/cache. Center tidak menambahkan endpoint untuk mengubah proses maklun cabang.

Skema database yang sudah ada digunakan kembali, tanpa SQL baru. Mutasi katalog/master/migrasi memakai transaksi dan kunci toko; kegagalan cache setelah commit dikembalikan lewat cache_updated. Pemanggilan halaman PHP belum dialihkan.

Validasi singkat `npm run test:center-stock:local`: 22 pemeriksaan lulus pada db_lokal yang sudah berjalan, termasuk laporan stok, aktivitas dan detail arsip nyata, maklun, CRUD/CSV (termasuk pemisah titik koma dengan header berkutip), hubungan master, penerapan nama tanpa menimpa harga, provision berulang tanpa duplikasi, penolakan perubahan hubungan usang dan penghapusan barang bersejarah, serta migrasi dua barang dengan bulan awal berbeda dan saldo gabungan 13,1250. Semua data uji dibatalkan melalui ROLLBACK; cache/realtime tidak dikirim. Pemeriksaan format juga lulus.

Endpoint kelompok 6, di bawah `/api/center` dan tetap memerlukan sesi administrator Center:

- `GET /production?store_id=...&start_date=...&end_date=...`: rekap produk yang stoknya dikelola, termasuk perkalian ukuran untuk satuan M/M2 seperti ProductionController PHP. Tanpa store_id, seluruh toko yang diizinkan digabung menurut nama/satuan; filter toko yang tidak diizinkan ditolak.
- `GET /analysis?start_date=...&end_date=...`: jumlah pesanan, nominal, pendapatan dan jumlah status pembayaran per toko mengikuti query analisis PHP. `GET /analysis/receivables?store_id=...` memakai ID toko numerik (opsional) dan mengembalikan daftar piutang serta total; pengelompokan DP/LUNAS mengikuti implementasi lama. Toko mengikuti access administrator.
- `GET /tutorials`, `GET /tutorials/:id`, POST `/tutorials`, `/tutorials/:id/update`, `/tutorials/:id/delete`. Field title, category, content; unggah multipart video dan thumbnail opsional. Batas judul 200 karakter, kategori 100 karakter, isi 1 MB, video 100 MB (MP4/WebM/OGV), thumbnail 5 MB (JPG/PNG/WebP, maksimal 10000 piksel per sisi). Video baru wajib disertai thumbnail. File video masuk lewat penyimpanan sementara di disk agar tidak menahan seluruh video di RAM; header format dan isi gambar diperiksa. Nama file dibuat acak. updated_at diperbarui di database; file baru dibersihkan bila simpan gagal dan file lama dihapus setelah transaksi berhasil. File tutorial tetap di video/tutorials dan image/tutorials agar pembacaan/cache MgoApp yang sudah ada tetap sesuai.
- `GET /checklist-master`: tabel/kategori/grup/item aktif beserta hidden_stores dan daftar toko. POST `/checklist-master/:type` untuk menambah, `/:type/:id/update` untuk mengubah nama, `/:type/:id/delete` untuk menonaktifkan; type memakai table/category/group/item. Tambah anak memakai table_id/category_id/group_id sesuai tingkat. Urutan baru mengikuti MAX(sort_order)+1 pada lingkup induknya. Hapus bersifat soft delete, sehingga riwayat pemeriksaan tidak dihapus.
- POST `/checklist-master/visibility`: entity_type, entity_id, store_ids (array atau daftar dipisah koma); kosong berarti terlihat di semua toko. Induk/ID checklist serta toko harus tersedia. Checklist global dan tutorial tetap dapat dikelola administrator Center seperti halaman PHP sebelumnya; tidak menambahkan role ALL baru untuk keduanya.
- `GET /branch-checks?store_id=...&check_date=YYYY-MM-DD`: pohon checklist yang terlihat pada toko, hasil/status/catatan/foto, ringkasan dan 10 riwayat terakhir. Grup tanpa item tetap menjadi satu unsur pengecekan. Jika semua anak aktif disembunyikan, induknya juga tidak ditampilkan, mengikuti PHP.
- POST `/stores/:storeId/branch-checks`: check_date, summary_note, items berisi id/kind (item/group)/status (ok/not_ok/null)/notes. checked_by diambil dari sesi Center. Menyimpan ulang tanggal/toko yang sama memperbarui header dan hasil, tanpa menghapus hasil lama yang tidak dikirim. ID tersembunyi/tidak aktif dan pengiriman ID berulang ditolak sebelum menulis.
- POST `/stores/:storeId/branch-checks/photos`, multipart photo maksimal 5 MB, branch_check_id, kind/id opsional; POST `/photos/:id/delete` pada awalan yang sama untuk menghapus foto. Foto harus milik pengecekan pada toko URL. Folder lama image/branch_check/nama_toko/tahun/bulan/tanggal dipertahankan; foto didekode sebagai JPG/PNG/WebP dan memakai nama acak. Penghapusan file dibatasi ke lokasi upload. Cakupan toko BranchCheck diperketat mengikuti access seperti endpoint Center lain, menggantikan query PHP lama yang mengembalikan semua toko tanpa memakai parameter access.

Tidak ada SQL baru pada kelompok 6. `npm run test:center-operations:local` lulus 28 pemeriksaan singkat pada db_lokal: baca lima modul/piutang, tanggal tidak valid, CRUD checklist dan soft delete, visibilitas anak/induk, simpan hasil pemeriksaan, unggah/hapus foto, penolakan gambar palsu, CRUD tutorial/updated_at, penyimpanan video dengan thumbnail, penolakan video tanpa thumbnail dan pembersihan file setelah penghapusan. Semua data uji dibatalkan melalui ROLLBACK; file uji hanya memakai direktori sementara. Pemeriksaan format lulus.

Keenam kelompok backend Center sudah diimplementasikan di Express. **Pengalihan halaman/form/query langsung PHP belum dilakukan**: tahap berikutnya adalah adapter sesi/login Center dan pemanggilan endpoint pada halaman per kelompok. Jangan menghapus controller PHP atau menganggap Center production sudah memakai Express sebelum pengalihan itu selesai.

## Daftar perapihan validasi ke requests

Kerjakan lima tahap per kelompok. Folder `src/requests` menyimpan normalisasi dan validasi input; controller menangani proses bisnis, model menangani database. Autentikasi, izin, rate limit dan pembatasan body tetap di middleware. Pertahankan action, pesan, status HTTP, tipe data, perhitungan, cache dan perilaku aplikasi yang sudah berjalan. Endpoint baca hanya perlu request jika mempunyai input yang perlu divalidasi; jangan membuat file kosong untuk setiap action.

| Selesai | Urutan | Modul dan cakupan |
|---|---|---|
| [x] | 1 | Auth: normalisasi login, validasi reCAPTCHA dan format tiket Center. `LoginRequest` dan `DesktopLoginRequest`; tes request serta 15 alur autentikasi lulus. |
| [x] | 2 | User: input update profil, pengaturan dan foto. |
| [x] | 3 | Store dan Setting: parameter toko, logo dan pengaturan. |
| [x] | 4 | Product: pencarian/filter, kategori, produk, finishing dan stok. |
| [x] | 5 | Pendukung Product: varian, harga bertingkat, paket, konversi laser, bundle, pengaturan dan migrasi finishing. |
| [x] | 6 | Order dan OrderItem: tambah/ubah item, ukuran, jumlah, finishing, diskon, proses, project dan maklun; rumus harga tetap pada proses bisnis. |
| [x] | 7 | Payment: input pembayaran, nominal dan metode. |
| [x] | 8 | Finance: filter interval, pengeluaran dan bukti transfer; perhitungan refreshFinance tetap dipertahankan. |
| [x] | 9 | Report dan MaklunReport: filter toko, tanggal, order dan maklun. |
| [x] | 10 | Meter: filter laporan; perhitungan meteran tetap pada proses bisnis. |
| [x] | 11 | Failure dan FailureReason: input kegagalan, alasan, jumlah dan varian. |
| [x] | 12 | GlobalStock dan GlobalStockReport: input stok masuk/keluar, pengiriman serta filter laporan. |
| [x] | 13 | Location: parameter pemilihan lokasi. |
| [x] | 14 | Notification: parameter daftar, target dan status baca. |
| [x] | 15 | Help dan Tutorial: input bantuan, file dan parameter tutorial. |
| [x] | 16 | Dataset: parameter pemeriksaan/pembaruan cache. |

Pengerjaan berikutnya dilakukan lima tahap sekaligus:

- Kelompok 1, tahap 2-6: selesai (User, Store/Setting, Product, pendukung Product, Order/OrderItem).
- Kelompok 2, tahap 7-11: selesai (Payment, Finance, Report/MaklunReport, Meter, Failure/FailureReason).
- Kelompok 3, tahap 12-16: selesai (GlobalStock/laporan, Location, Notification, Help/Tutorial, Dataset).

Kelompok 1 menambahkan request untuk profil, mesin/logo, tema, produk/finishing/stok/pencarian, pilihan varian/laser, isi bundle, serta data order/item/diskon/maklun. Controller pendukung yang hanya membaca aturan atau menghitung harga tidak diberi request kosong; validasi yang bergantung pada data database, stok, satuan dan relasi tetap dalam proses bisnis. Perhitungan harga bertingkat, paket dan meteran tidak dipindahkan.

Validasi kelompok 1: 35 perbandingan User, 46 Store, 70 Setting, 40 Product dan 122 Order lulus, termasuk efek database, stok, cache dan kompatibilitas PHP. Tes menggunakan database/folder sementara. Pemeriksaan format kode juga lulus. Tidak perlu SQL atau pembaruan frontend.

Kelompok 2 menambahkan PaymentRequest, FinanceRequest, ReportRequest, MeterRequest, FailureRequest dan FailureReasonRequest. Input nominal/metode pembayaran, tanggal/keterangan keuangan, rentang/pencarian laporan, serta input kegagalan dan alasan legacy dipisahkan. MaklunReport memakai rentang dari ReportRequest tanpa request tambahan karena tidak menerima HTTP langsung. Transaksi, pelunasan, refreshFinance, perhitungan kerugian, meteran dan resolusi master alasan tetap dalam controller/model.

Validasi kelompok 2: 57 perbandingan Payment, 49 Finance, 105 Report dan 8 Failure lulus pada database/folder sementara. `npm run test:requests` memeriksa nominal/desimal, tanggal kabisat/tidak valid, metode, filter laporan/meteran/default hari Jakarta, ID varian/alasan dan kompatibilitas teks alasan lama. Pada Meter hanya pemetaan filter tanggal yang dipindahkan; perhitungan meteran tidak diubah dan pengujian seluruh meteran pada db_lokal tidak diulang. Tidak perlu SQL atau pembaruan frontend.

Kelompok 3 menambahkan GlobalStockRequest, LocationRequest, NotificationRequest dan HelpRequest. Parsing bulan, tanggal dan angka stok, koordinat lokasi, halaman/status baca notifikasi, pemeriksaan cabang realtime, serta data dan batas gambar bantuan dipisahkan. GlobalStockReport hanya mengolah data internal; Tutorial membaca seluruh daftar tanpa parameter, sedangkan Dataset memakai cabang dari sesi. Ketiganya tidak diberi file request kosong. Pembatasan parser upload, transaksi dan perhitungan stok, pemilihan master tujuan, publikasi Ably dan cache tetap berjalan seperti sebelumnya.

Validasi kelompok 3: 12 perbandingan Stok Opname, 5 Location, 11 Notification, 6 Help/Tutorial dan 7 Dataset lulus pada database/folder sementara; skenario realtime Ably memakai pengujian terisolasi. Tes upload bantuan kini menyertakan Origin aplikasi seperti request lain agar sesuai proteksi CSRF yang sudah berlaku. `test:requests` mencakup presisi 4 desimal, stok negatif, tanggal, koordinat nol/null, isolasi cabang dan status baca, serta format/ukuran gambar. Pemeriksaan format lulus. Tidak perlu SQL atau pembaruan frontend.

Ketiga kelompok pemindahan input selesai. Validasi yang bergantung pada data database, izin, transaksi dan rumus bisnis tetap di middleware/controller/model sesuai fungsinya.

Setelah setiap kelompok: jalankan tes terarah yang sesuai, cek format kode, lalu perbarui status di sini. Checklist ini khusus pemindahan validasi, terpisah dari status migrasi PHP ke Express di bawah.

Status keamanan autentikasi terbaru: Express hanya menerima JWT dengan `sid` yang masih aktif pada `mgo_auth_sessions`, melalui Bearer atau cookie `mgo_api_token`. Cookie identitas legacy/PHPSESSID saja dan JWT tanpa `sid` ditolak. Keterangan penerimaan cookie/sesi PHP pada hasil migrasi lama di bawah merupakan riwayat sebelum pengamanan ini.


Sumber utama: `../MgoAll/admin/api/routes.php`, controller, model, middleware, dan fungsi PHP yang dipanggilnya. Tujuan: `MgoApi/src`. Klien acuan: MgoApp yang sedang dipakai.

**Status: migrasi seluruh API belum selesai.** Implementasi Produk sudah lulus 40 perbandingan PHP-Express pada seluruh 19 action dengan MariaDB terisolasi. Users juga sudah lulus 35 perbandingan langsung PHP-Express untuk seluruh 3 action; Store sudah lulus 33 perbandingan untuk seluruh 7 action. Setting sudah lulus 70 perbandingan, termasuk tema dan metadata versi. Order sudah lulus 122 perbandingan pada action aktif dan skenario berurutan. Payment sudah lulus 57 perbandingan termasuk dependensi rekap keuangan. Finance sudah lulus 49 perbandingan untuk seluruh 7 action aktif, model, upload dan sinkronisasi. Report sudah lulus 106 perbandingan untuk seluruh 11 action, model laporan dan maklun. Meter sudah lulus 217 perbandingan memakai database lokal db_lokal pada 4 toko. Failure sudah lulus 8 pengujian PHP-Express terarah pada seluruh 5 action. Stok Opname sudah lulus 12 perbandingan terarah pada seluruh 9 action. Location sudah lulus 5 perbandingan terarah untuk 2 action. Help dan Tutorial selesai dengan 6 perbandingan terarah PHP-Express pada 3 action. Dataset lulus 7 perbandingan terarah untuk endpoint pembaruan cache. Modul lain masih perlu dikerjakan; uji MgoApp terpasang dan pengalihan production belum dilakukan.

## Cara mengerjakan

- Kerjakan satu modul sampai routing, seluruh fungsi controller, model, middleware, helper, respons, dan cache modul itu sesuai. Bukan hanya satu endpoint GET.
- Selesaikan Produk dahulu, lalu User, dan lanjut menurut urutan di bawah. Fondasi autentikasi/response/cache yang dibutuhkan harus dikerjakan bersama modul pertama; bukan ditunda sampai production dipindahkan.
- Checklist rinci Produk ada di [MIGRASI_PRODUK.md](MIGRASI_PRODUK.md). Dokumen ini adalah daftar induk seluruh API.
- Pertahankan action, parameter, method, format respons, tipe data, dan perilaku yang dipakai aplikasi lama. Alias REST boleh ditambahkan, tetapi bukan pengganti action lama.
- Endpoint Produk, User, Store, Setting, Order, Payment, Finance, Report, Meter, Failure, Stok Opname, dan Location sudah menerima cookie/sesi PHP dan JWT; Auth juga sudah diterjemahkan dan diuji; Notification juga sudah diterjemahkan dan diuji. Uji autentikasi terisolasi belum menggantikan uji langsung MgoApp.
- Terjemahkan dependensi yang tidak mempunyai route sendiri: validasi, harga/satuan, komponen, transaksi, stok, global master, arsip, file, cache, dan notifikasi.
- Setiap modul diperiksa terhadap PHP terbaru dan pemanggilan MgoApp. Catat perbedaan atau bug sumber; jangan mengubah hasil diam-diam.
- Tidak termasuk memindahkan tampilan Center/customer/shopee. Semua dependensi API admin yang diperlukan tetap termasuk.

## Urutan dan hasil yang wajib diselesaikan

| Selesai | Tahap | Cakupan |
|---|---|---|
| [ ] | 0. Fondasi bersama | Konfigurasi DB/penyimpanan, koneksi dan transaksi, router, parser request, respons/error, CORS, autentikasi sesi/cookie/login desktop, izin dan pembatasan toko, waktu Asia/Jakarta, uang/desimal, penanda cache/notifikasi. |
| [x] | 1. Produk: implementasi dan uji integrasi | Semua 19 action produk/kategori/finishing; CRUD/stok, pagination/pencarian varian, global master harga, varian/komponen, tingkatan, promo, paket, laser, bundle, penghapusan finishing dengan pemeriksaan referensi. |
| [x] | 2. User: implementasi dan uji integrasi | Daftar, update, initial, pengaturan/foto/role dan validasi. Jangan menghidupkan kembali tambah/hapus user yang sudah dipindah ke Center. |
| [x] | 3. Store: implementasi dan uji integrasi | Detail/nama/logo toko, mesin dan CRUD mesin, izin toko/pengguna, pembacaan file logo. Tidak ada endpoint upload logo atau update toko di API admin PHP saat ini. |
| [x] | 4. Setting: implementasi dan uji integrasi | Tema, versi aplikasi dan fungsi setting yang masih dipakai, termasuk respons file/update jika dipanggil aplikasi. |
| [x] | 5. Order: implementasi dan uji integrasi | Seluruh action aktif order/item, harga, varian/paket/laser/promo/tingkatan, finishing terpisah, diskon, stok/refund, transaksi, proses, maklun, catatan/project dan cache. delete_order adalah deklarasi usang; arsip dikerjakan pada Report. |
| [x] | 6. Payment: implementasi dan uji integrasi | Tambah pembayaran dan daftar pembayaran nota; nominal desimal, status/metode, proses order, transaksi dan rekap keuangan. Deklarasi update_payment/delete_payment usang; pengelolaannya ada di Center. |
| [x] | 7. Finance: implementasi dan uji integrasi | Rekap, pemasukan, pengeluaran/kategori, transfer dan sinkronisasi interval; rumus refreshFinance dipertahankan. Empat deklarasi mutasi usang tetap 404. |
| [x] | 8. Report: implementasi dan uji integrasi | Laporan, detail transaksi, piutang, capture, analisis, omset, pemakaian, statistik, arsip dan maklun; termasuk controller/model pendukung laporan. |
| [x] | 9. Meter: implementasi dan uji integrasi | Semua kelompok meteran dan alias lama, perhitungan varian/komponen, bundle, finishing, bahan, rasio print dan pembulatan. |
| [x] | 10. Failure: implementasi dan uji terarah | Master alasan, daftar/tambah/update/hapus kegagalan, harga global per varian, stok, format alasan aplikasi lama/baru sesuai PHP. |
| [x] | 11. Global Stock / Stok Opname: implementasi dan uji terarah | Semua endpoint stok, kelompok/kategori, stok toko lain, pengiriman, transaksi stok harian, hubungan master, riwayat dan laporan pendukung. |
| [x] | 12. Location: implementasi dan uji terarah | Daftar dan pemilihan lokasi; validasi serta dampaknya pada sesi/data pengguna. |
| [x] | 13. Notification: implementasi dan uji integrasi | Notifikasi masuk/proses maklun dan tindakan Center, judul/isi, target cabang, status dibaca per cabang, timezone dan penanda pembaruan tanpa polling tambahan. |
| [x] | 14. Help: implementasi dan uji terarah | Daftar dan pembuatan bantuan, jawaban, izin, file/upload dan respons aplikasi. |
| [x] | 15. Tutorial: implementasi dan uji terarah | Data tutorial, `updated_at`, URL/file video dan kontrak cache lokal aplikasi. |
| [x] | 16. Dataset: implementasi dan uji terarah | Semua penanda update modul dan trigger order sesuai toko/sesi; pembacaan/penulisan cache dan kompatibilitas MgoApp lama. |
| [x] | 17. Auth: implementasi dan uji integrasi | Login, desktop_login, logout, session dan test_connection lulus 12 uji terarah. Uji MgoApp terpasang tetap diperlukan; tidak menutup fondasi tahap 0. |
| [ ] | 18. Verifikasi dan pengalihan | Uji semua action pada salinan database yang sama, uji MgoApp yang sudah beredar, konfigurasi hosting/reverse proxy, file bersama, restart/deployment, backup dan rollback pengalihan PHP ke Express. |

Centang tahap Produk, User, Store, Setting, Order, Payment, Finance, Report, Meter, Failure, Stok Opname, dan Location menyatakan implementasi dan uji integrasi selesai; syarat pengalihan tetap terbuka pada tahap 18. Fondasi bersama yang diterapkan untuk Produk belum otomatis menutup kebutuhan semua modul lain.

## Definisi satu modul selesai

- [ ] Semua action dan semua cabang proses pada controller PHP telah dipetakan ke Express, termasuk helper internal.
- [ ] Model/SQL dan fungsi pendukung sudah diterjemahkan; tidak bergantung pada kolom atau tabel lama yang sudah ditinggalkan PHP.
- [ ] Validasi, izin toko/pengguna, autentikasi, kondisi kosong/gagal dan pesan respons sudah dibandingkan.
- [ ] Perubahan data memakai transaksi/rollback dan penanda cache yang sama; data lama dan aplikasi lama tetap didukung sesuai kontrak PHP.
- [ ] Pengujian PHPâ€“Express memakai fixture/database salinan yang sama dan pengujian langsung dari MgoApp lulus. Uji simulasi saja belum menutup checklist.
- [ ] Checklist route di bawah dan status modul diperbarui dengan bukti pengujian. Commit/push dilakukan ketika diminta.

## Inventaris seluruh action PHP

Status awal di bawah hanya menunjukkan apakah nama action ditemukan dalam ekspor route Express. **Produk, User, Store, Setting, Order, Payment, Finance, Report, Meter, Failure, Stok Opname, dan Location sudah diverifikasi dengan fixture/database lokal; modul lainnya masih terbuka.** Action dengan kerangka lama harus diterjemahkan ulang bila berbeda; action yang belum ada harus ditambahkan. Daftar dibaca dari route PHP, bukan ditebak dari nama controller.

### AuthController â€” 5 action

| Selesai | Action | Fungsi PHP | Middleware PHP | Kondisi route Express awal |
|---|---|---|---|---|
| [x] | `test_connection` | `testConnection` | Tanpa auth pada route | Lulus uji Auth terarah |
| [x] | `login` | `login` | Tanpa auth pada route | Lulus uji Auth terarah |
| [x] | `desktop_login` | `desktopLogin` | Tanpa auth pada route | Lulus tiket PHP?Express |
| [x] | `logout` | `logout` | auth | Lulus uji Auth terarah |
| [x] | `session` | `session` | Tanpa auth pada route | Lulus uji Auth terarah |

### DatasetController â€” 1 action

| Selesai | Action | Fungsi PHP | Middleware PHP | Kondisi route Express awal |
|---|---|---|---|---|
| [x] | `check_update_dataset` | `checkUpdate` | auth | Lulus uji terarah PHP-Express |

### UserController â€” 3 action

| Selesai | Action | Fungsi PHP | Middleware PHP | Kondisi route Express awal |
|---|---|---|---|---|
| [x] | `users` | `index` | auth | Lulus PHP-Express (fixture) |
| [x] | `update_user` | `update` | auth | Lulus PHP-Express (fixture) |
| [x] | `get_initial` | `getInitial` | auth | Lulus PHP-Express (fixture) |


### NotificationController â€” 2 action

| Selesai | Action | Fungsi PHP | Middleware PHP | Kondisi route Express awal |
|---|---|---|---|---|
| [x] | `notifications` | `index` | auth | Lulus uji terarah PHP?Express |
| [x] | `read_notification` | `read` | auth | Lulus uji terarah PHP?Express |

### HelpController â€” 2 action

| Selesai | Action | Fungsi PHP | Middleware PHP | Kondisi route Express awal |
|---|---|---|---|---|
| [x] | `create_help` | `create` | auth | Lulus uji terarah PHP-Express |
| [x] | `helps` | `index` | auth | Lulus uji terarah PHP-Express |

### StoreController â€” 7 action

| Selesai | Action | Fungsi PHP | Middleware PHP | Kondisi route Express awal |
|---|---|---|---|---|
| [x] | `store` | `store` | auth | Lulus PHP-Express (fixture) |
| [x] | `machines` | `machines` | auth | Lulus PHP-Express (fixture) |
| [x] | `create_machine` | `createMachine` | auth | Lulus PHP-Express (fixture) |
| [x] | `update_machine` | `updateMachine` | auth | Lulus PHP-Express (fixture) |
| [x] | `delete_machine` | `deleteMachine` | auth | Lulus PHP-Express (fixture) |
| [x] | `store_names` | `storeName` | auth | Lulus PHP-Express (fixture) |
| [x] | `store_logo` | `storeLogo` | Tanpa auth pada route | Lulus PHP-Express (fixture) |


### SettingController â€” 3 action

| Selesai | Action | Fungsi PHP | Middleware PHP | Kondisi route Express awal |
|---|---|---|---|---|
| [x] | `theme` | `changeTheme` | auth | Lulus PHP-Express (fixture) |
| [x] | `test` | `test` | Tanpa auth pada route | Usang: fungsi PHP tidak ada; Express tetap 404 |
| [x] | `app_version` | `appVersion` | Tanpa auth pada route | Lulus PHP-Express (fixture) |


### ProductController â€” 19 action

| Selesai | Action | Fungsi PHP | Middleware PHP | Kondisi route Express awal |
|---|---|---|---|---|
| [x] | `products` | `index` | auth | Lulus PHP-Express (fixture) |
| [x] | `products_by_category` | `getProductByCategory` | auth | Lulus PHP-Express (fixture) |
| [x] | `create_product` | `createProduct` | auth | Lulus PHP-Express (fixture) |
| [x] | `update_product` | `updateProduct` | auth | Lulus PHP-Express (fixture) |
| [x] | `delete_product` | `deleteProduct` | auth | Lulus PHP-Express (fixture) |
| [x] | `update_stock_product` | `updateStock` | auth | Lulus PHP-Express (fixture) |
| [x] | `pagination_products` | `getProductByPagination` | auth | Lulus PHP-Express (fixture) |
| [x] | `search_order_products` | `searchOrderProducts` | auth | Lulus PHP-Express (fixture) |
| [x] | `finishings` | `getFinishing` | auth | Lulus PHP-Express (fixture) |
| [x] | `finishing_by_category` | `getFinishingByCategory` | auth | Lulus PHP-Express (fixture) |
| [x] | `product_finishing_prices` | `getProductFinishingPrices` | auth | Lulus PHP-Express (fixture) |
| [x] | `product_laser_conversions` | `getProductLaserConversions` | auth | Lulus PHP-Express (fixture) |
| [x] | `product_variants` | `getProductVariants` | auth | Lulus PHP-Express (fixture) |
| [x] | `product_bundles` | `getProductBundles` | auth | Lulus PHP-Express (fixture) |
| [x] | `create_finishing` | `createFinishing` | auth | Lulus PHP-Express (fixture) |
| [x] | `update_finishing` | `updateFinishing` | auth | Lulus PHP-Express (fixture) |
| [x] | `delete_finishing` | `deleteFinishing` | auth | Lulus PHP-Express (fixture) |
| [x] | `update_stock_finishing` | `updateStockFinishing` | auth | Lulus PHP-Express (fixture) |
| [x] | `categories` | `getCategory` | auth | Lulus PHP-Express (fixture) |


### OrderController â€” 18 action

| Selesai | Action | Fungsi PHP | Middleware PHP | Kondisi route Express awal |
|---|---|---|---|---|
| [x] | `get_orders` | `index` | auth | Lulus PHP-Express (fixture) |
| [x] | `create_order` | `create` | auth | Lulus PHP-Express (fixture) |
| [x] | `update_order` | `update` | auth | Lulus PHP-Express (fixture) |
| [x] | `delete_order` | `delete` | auth | Usang: metode PHP tidak ada; Express 404 |
| [x] | `history_name_and_nomor` | `getHistoryNameAndNomor` | auth | Lulus PHP-Express (fixture) |
| [x] | `trigger_order_update` | `triggerOrderUpdate` | auth | Lulus PHP-Express (fixture) |
| [x] | `order_detail` | `orderDetail` | auth | Lulus PHP-Express (fixture) |
| [x] | `item_price` | `fullPrice` | auth | Lulus PHP-Express (fixture) |
| [x] | `create_order_item` | `createItem` | auth | Lulus PHP-Express (fixture) |
| [x] | `update_item` | `updateItem` | auth | Lulus PHP-Express (fixture) |
| [x] | `delete_order_item` | `deleteItem` | auth | Lulus PHP-Express (fixture) |
| [x] | `delete_order_discount` | `deleteDiscount` | auth | Lulus PHP-Express (fixture) |
| [x] | `full_price_item` | `fullPrice` | auth | Lulus PHP-Express (fixture) |
| [x] | `update_maklun` | `updateMaklun` | auth | Lulus PHP-Express (fixture) |
| [x] | `update_maklun_process` | `updateMaklunProcess` | auth | Lulus PHP-Express (fixture) |
| [x] | `update_project` | `updateProject` | auth | Lulus PHP-Express (fixture) |
| [x] | `update_customer_note` | `createNote` | auth | Lulus PHP-Express (fixture) |
| [x] | `update_detail_note` | `createNoteDetail` | auth | Lulus PHP-Express (fixture) |


### LocationController â€” 2 action

| Selesai | Action | Fungsi PHP | Middleware PHP | Kondisi route Express awal |
|---|---|---|---|---|
| [x] | `locations` | `index` | auth | Lulus uji terarah PHP-Express |
| [x] | `set_location` | `setLocation` | auth | Lulus uji terarah PHP-Express |

### PaymentController â€” 4 action

| Selesai | Action | Fungsi PHP | Middleware PHP | Kondisi route Express awal |
|---|---|---|---|---|
| [x] | `create_payment` | `create` | auth | Lulus PHP-Express (fixture) |
| [x] | `update_payment` | `update` | auth | Usang: metode PHP tidak ada; Express 404 |
| [x] | `delete_payment` | `delete` | auth | Usang: metode PHP tidak ada; Express 404 |
| [x] | `order_payment` | `orderPayment` | auth | Lulus PHP-Express (fixture) |


### FinanceController â€” 11 action

| Selesai | Action | Fungsi PHP | Middleware PHP | Kondisi route Express awal |
|---|---|---|---|---|
| [x] | `finance` | `finance` | auth | Lulus PHP-Express (fixture) |
| [x] | `create_income` | `createIncome` | auth | Lulus PHP-Express (fixture) |
| [x] | `update_income` | `updateIncome` | auth | Deklarasi usang; metode PHP tidak ada, tetap 404 |
| [x] | `delete_income` | `deleteIncome` | auth | Deklarasi usang; metode PHP tidak ada, tetap 404 |
| [x] | `expenditure_categories` | `expenditureCategories` | auth | Lulus PHP-Express (fixture) |
| [x] | `create_expenditure` | `createExpenditure` | auth | Lulus PHP-Express (fixture) |
| [x] | `update_expenditure` | `updateExpenditure` | auth | Deklarasi usang; metode PHP tidak ada, tetap 404 |
| [x] | `delete_expenditure` | `deleteExpenditure` | auth | Deklarasi usang; metode PHP tidak ada, tetap 404 |
| [x] | `create_tf` | `createTf` | auth | Lulus PHP-Express (fixture) |
| [x] | `delete_tf` | `deleteTf` | auth | Lulus PHP-Express (fixture) |
| [x] | `sync_finance` | `syncFinanceInterval` | auth | Lulus PHP-Express (fixture) |

### ReportController â€” 11 action

| Selesai | Action | Fungsi PHP | Middleware PHP | Kondisi route Express awal |
|---|---|---|---|---|
| [x] | `report` | `index` | auth | Lulus PHP-Express (fixture) |
| [x] | `transactions_detail` | `transactionsDetail` | auth | Lulus PHP-Express (fixture) |
| [x] | `all_detail_order` | `allDetailOrderByIntervalDate` | auth | Lulus PHP-Express (fixture) |
| [x] | `piutang` | `piutang` | auth | Lulus PHP-Express (fixture) |
| [x] | `transactions_capture` | `transactionsCapture` | auth | Lulus PHP-Express (fixture) |
| [x] | `order_analysis` | `orderAnalysis` | auth | Lulus PHP-Express (fixture) |
| [x] | `omset_item` | `omsetItem` | auth | Lulus PHP-Express (fixture) |
| [x] | `product_used` | `productUsed` | auth | Lulus PHP-Express (fixture) |
| [x] | `statistics` | `statistics` | auth | Lulus PHP-Express (fixture) |
| [x] | `order_archive` | `orderArchive` | auth | Lulus PHP-Express (fixture) |
| [x] | `maklun` | `maklun` | auth | Lulus PHP-Express (fixture) |

### FailureReasonController â€” 1 action

| Selesai | Action | Fungsi PHP | Middleware PHP | Kondisi route Express awal |
|---|---|---|---|---|
| [x] | `failure_reasons` | `index` | auth | Lulus uji terarah PHP-Express |

### FailureController â€” 4 action

| Selesai | Action | Fungsi PHP | Middleware PHP | Kondisi route Express awal |
|---|---|---|---|---|
| [x] | `failure` | `index` | auth | Lulus uji terarah PHP-Express |
| [x] | `create_failure` | `create` | auth | Lulus uji terarah PHP-Express |
| [x] | `update_failure_info` | `updateInfo` | auth | Lulus uji terarah PHP-Express |
| [x] | `delete_failure` | `delete` | auth | Lulus uji terarah PHP-Express |

### GlobalStockController â€” 9 action

| Selesai | Action | Fungsi PHP | Middleware PHP | Kondisi route Express awal |
|---|---|---|---|---|
| [x] | `global_stock` | `index` | auth | Lulus uji terarah PHP-Express |
| [x] | `get_store_global_stock` | `getAvailableStores` | auth | Lulus uji terarah PHP-Express |
| [x] | `get_other_store_stock` | `getOtherStoresStocks` | auth | Lulus uji terarah PHP-Express |
| [x] | `deliveries_global_stock` | `getDeliveries` | auth | Lulus uji terarah PHP-Express |
| [x] | `categories_global_stock` | `getCategories` | auth | Lulus uji terarah PHP-Express |
| [x] | `grouped_stock_global_stock` | `getGroupedStocks` | auth | Lulus uji terarah PHP-Express |
| [x] | `global_stocks_by_store` | `getStockByStoreId` | auth | Lulus uji terarah PHP-Express |
| [x] | `send_global_stock` | `sendStock` | auth | Lulus uji terarah PHP-Express |
| [x] | `update_daily_global_stock` | `updateDailyStock` | auth | Lulus uji terarah PHP-Express |

### MeterController â€” 15 action

| Selesai | Action | Fungsi PHP | Middleware PHP | Kondisi route Express awal |
|---|---|---|---|---|
| [x] | `meter_outdoor` | `getOutdoor` | auth | Lulus PHP-Express (db_lokal) |
| [x] | `meter_indoor` | `getIndoor` | auth | Lulus PHP-Express (db_lokal) |
| [x] | `meter_jersey` | `getJersey` | auth | Lulus PHP-Express (db_lokal) |
| [x] | `meter_pakaian` | `getPakaian` | auth | Lulus PHP-Express (db_lokal) |
| [x] | `meter_components` | `getComponents` | auth | Lulus PHP-Express (db_lokal) |
| [x] | `meter_akrilik` | `getAkrilik` | auth | Lulus PHP-Express (db_lokal) |
| [x] | `meter_laser` | `getLaser` | auth | Lulus PHP-Express (db_lokal) |
| [x] | `meter_sublim` | `getSublim` | auth | Lulus PHP-Express (db_lokal) |
| [x] | `meter_mercendise_akrilik` | `getMercendiseAkrilik` | auth | Lulus PHP-Express (db_lokal) |
| [x] | `meter_dtf` | `getDtf` | auth | Lulus PHP-Express (db_lokal) |
| [x] | `meter_cetakan` | `getCetakan` | auth | Lulus PHP-Express (db_lokal) |
| [x] | `meter_pelengkap` | `getPelengkap` | auth | Lulus PHP-Express (db_lokal) |
| [x] | `meter_bahan_sublim` | `getBahanSublim` | auth | Lulus PHP-Express (db_lokal) |
| [x] | `meter_finishing_jersey` | `getFinishingJersey` | auth | Lulus PHP-Express (db_lokal) |
| [x] | `meter_finishing_pakaian` | `getFinishingPakaian` | auth | Lulus PHP-Express (db_lokal) |

### TutorialController â€” 1 action

| Selesai | Action | Fungsi PHP | Middleware PHP | Kondisi route Express awal |
|---|---|---|---|---|
| [x] | `tutorials` | `tutorials` | Tanpa auth pada route | Lulus uji terarah PHP-Express |

## Ringkasan cakupan awal

- 118 action dari 18 controller yang terdaftar pada route PHP.
- 33 action belum ditemukan pada route Express saat inventarisasi. Sisanya tetap perlu pemeriksaan implementasi.
- Controller tanpa route langsung tetap diperiksa sebagai dependensi, terutama FinishingMigration, FinishingSale, ProductionComponent, seluruh Product* pendukung, GlobalStockReport dan MaklunReport.
- Model terkait mencakup antara lain Activity, User, Store, Setting, Product*, GlobalProduct, GlobalFinishing, Order, OrderDiscount, Project, Payment, Finance, Report, Failure/FailureReason, GlobalStock/GlobalStockMaster, Location, Notification, Help, Tutorial dan LoginActivity.
- Ulangi inventaris jika `admin/api/routes.php` berubah. Nama action Express tambahan yang tidak terdapat pada PHP jangan otomatis dianggap perlu dipertahankan atau dipanggil aplikasi.

## Hasil modul User

Implementasi tiga action `users`, `update_user`, dan `get_initial` selesai. Model mengikuti PHP, termasuk helper lookup/auth/operator yang dipakai modul lain. Tambah/hapus user tidak tersedia di API admin, sesuai pemindahannya ke Center.

- [x] Daftar user dan initial dibatasi toko; password tidak disertakan pada daftar.
- [x] `production_sections`: null bila skema/data lama belum diatur, default OUTDOOR, tepat satu bagian untuk PRODUKSI, dan kosong untuk role lain.
- [x] Update ADMIN/MANAGER: normalisasi nama/username/initial, pengecekan username termasuk user dihapus, password opsional yang bisa diverifikasi PHP, serta field produksi.
- [x] Cookie login bertanda tangan PHP, file sesi PHP dan JWT memakai `ApiAuthMiddleware` bersama Produk. Perubahan role/toko membatalkan kredensial lama.
- [x] Foto memakai `BASE_PATH_UPLOAD/image/user/` dan tautan `BASE_URL_UPLOAD/image/user/`. Format JPG/PNG/GIF, ukuran maksimal 2 MB, dimensi maksimal 1200, target kompresi 120 KB.
- [x] Cache hanya mengubah penanda users toko terkait; header notifikasi tetap tersedia tanpa polling.
- [x] `npm run test:users`: 35 perbandingan PHP-Express pada MariaDB terisolasi, ditambah verifikasi password, sesi/cookie/JWT, izin, form-data asli melalui server HTTP PHP, skema lama, dan keamanan foto.
- [ ] Uji langsung dari MgoApp terpasang pada server staging sebelum pengalihan production.

Perbaikan keamanan yang disengaja: ID toko/user di luar akses ditolak; path `old_picture` dari request tidak dipakai untuk menghapus file. Foto baru yang gagal disimpan dibersihkan, sedangkan foto lama baru dihapus setelah update database berhasil. Tanpa foto baru, nama foto tetap diambil dari database. Foto default bersama tidak dihapus.

Penolakan izin mengembalikan 403 dan sesi tidak valid 401, tanpa redirect HTML. Gambar terlalu besar menghasilkan pesan yang jelas; pada PHP perilakunya juga dipengaruhi `upload_max_filesize`/`post_max_size`. Uji HTTP PHP menaikkan batas transport agar validator gambar 2 MB dari sumber PHP benar-benar diuji. Berkas hasil kompresi Sharp dan GD tidak harus identik secara biner.

`npm run test:users` memakai kebutuhan dan override lokasi binary yang sama dengan pengujian Produk (PHP CLI/HTTP server, MariaDB Windows, serta `MGO_TEST_MYSQL_BIN`, `MGO_TEST_PHP`, `MGO_PHP_SOURCE`). Semua data uji berada di instance sementara, bukan database konfigurasi lokal/production. Jangan mengunggah fixture pengujian sebagai endpoint production.

Jalur Help lama dipisahkan pada `LegacyHelpRoutes`; perilakunya belum dimigrasikan dan status Help tetap terbuka. Login/logout menyeluruh juga tetap menjadi pekerjaan modul Auth.

## Hasil modul Store

Seluruh 7 action selesai: `store`, `machines`, `create_machine`, `update_machine`, `delete_machine`, `store_names`, dan `store_logo`. Semua metode model Store yang masih dipakai sudah dicocokkan. Helper notifikasi lama yang tidak lagi digunakan dihapus dari model Store; modul Notification tetap memiliki tahap tersendiri.

- [x] Detail toko dan daftar mesin berdasarkan toko pengguna; urutan mesin menurut type/name mengikuti PHP.
- [x] Daftar toko untuk maklun mengecualikan toko pengguna dan tetap diurutkan berdasarkan nama. Field dan pesan respons mengikuti sumber, termasuk pesan lama store_names.
- [x] CRUD mesin untuk ADMIN/MANAGER, normalisasi input, validasi ID, respons data kosong berupa array, dan cache machines pada toko terkait.
- [x] Cookie/sesi PHP dan JWT memakai ApiAuthMiddleware; role/toko pengguna diperiksa ulang dari database.
- [x] Logo publik melalui `store_logo&path=store/nama-file`, berasal dari `BASE_PATH_UPLOAD/image/`, tanpa autentikasi seperti PHP. File dikirim sebagai stream dengan MIME dari isi gambar, Content-Length, cache satu hari dan CORS seperti sumber. PNG/JPEG/GIF/WebP/SVG/ICO diuji.
- [x] `npm run test:stores`: 33 perbandingan langsung PHP-Express pada MariaDB sementara. Membandingkan status HTTP, respons, perubahan database/cache, serta isi biner dan header logo melalui HTTP PHP asli.
- [x] Pemeriksaan tambahan: cookie/sesi/JWT, izin USER/MANAGER, pindah toko, JSON/form-data/urlencoded, data kosong, update tanpa perubahan, ID tidak ada/lintas toko, dan penolakan direktori/symlink logo yang keluar dari folder gambar.
- [ ] Uji langsung halaman Store dan logo nota dari MgoApp terpasang di staging sebelum pengalihan production.

Perbedaan yang disengaja: update mesin dibatasi `machine_id` **dan** `store_id`; ID yang tidak ditemukan pada toko pengguna ditolak dengan respons gagal, tanpa mengubah cache. PHP lama hanya membatasi update berdasarkan ID mesin, sehingga dapat mengubah mesin cabang lain. Hapus mesin tetap mengikuti PHP: query yang berhasil, meskipun tidak menghapus baris, dianggap sukses; SQL tetap membatasi toko. Izin ditolak 403 dan sesi tidak valid 401, tanpa redirect HTML.

Path logo tetap dinormalisasi seperti PHP, lalu realpath diperiksa agar hanya file di dalam direktori image yang dapat dibaca. Direktori dan symlink keluar ditolak. Format gambar di luar PNG/JPEG/GIF/WebP/SVG/ICO memakai MIME application/octet-stream; deteksi MIME umum PHP untuk file bukan gambar tidak diterjemahkan seluruhnya.

Pengujian Store memakai kebutuhan dan override lokasi binary yang sama dengan Produk/User. Fixture hanya untuk runner terisolasi, tidak untuk diunggah sebagai endpoint production. Modul ini tidak memindahkan CRUD toko dari Center maupun mengubah alur login/logout Auth yang belum dimigrasikan.

## Hasil modul Setting

Dua action aktif selesai: `theme` dan `app_version`. Seluruh metode model Setting serta helper controller `limit`/`updatePreviewPrint` juga diterjemahkan dan diuji langsung. Route `test` tercantum di PHP tetapi metodenya tidak ada; route ini ditandai usang, bukan dianggap fungsi yang sudah diterjemahkan.

- [x] Tema disimpan untuk user dari autentikasi; parameter user_id dari form tidak boleh mengubah pengguna lain.
- [x] Mendukung cookie/sesi PHP dan JWT melalui ApiAuthMiddleware. USER biasa juga boleh mengganti temanya sendiri.
- [x] Pembuatan setting baru, update termasuk tanpa perubahan, nilai mode setara PHP, respons sukses/gagal HTTP 200 dan data kosong berupa array.
- [x] Seluruh metode model: create, updateOneValue, getUserSettingByUserId, cekUserSetting dan getOneValue; allowlist kolom, konversi integer, serta hasil kosong mengikuti PHP.
- [x] Metadata versi publik mengikuti sumber PHP 2.1.5, termasuk min_required_version, URL desktop/Android, force_update, catatan rilis, serta field Linux bila tersedia pada file.
- [x] version.json dibaca tanpa cache memori; perubahan file langsung terbaca pada request berikutnya. File tidak ada mengembalikan 404; JSON rusak/kosong mengembalikan 500 seperti PHP.
- [x] Tidak menambahkan update dataset saat mengganti tema karena PHP juga tidak mengubah penanda cache. Header notifikasi tetap dikirim untuk request tema yang terautentikasi.
- [x] `npm run test:settings`: 70 perbandingan PHP-Express menggunakan MariaDB sementara dan file metadata sementara. Membandingkan respons/status, database dan cache; pemeriksaan tambahan mencakup sesi/cookie/JWT, perpindahan toko, pembatasan user_id, multipart dan urlencoded.
- [ ] Uji pergantian tema dan cek pembaruan dari MgoApp terpasang pada staging sebelum pengalihan production.

Konfigurasi opsional `APP_VERSION_FILE` menunjuk file metadata versi bersama dengan PHP (misalnya path absolut admin/controllers/version.json selama transisi). Tanpa pengaturan ini, Express membaca src/controllers/version.json yang sudah disamakan dengan sumber PHP. Pilih satu file bersama atau perbarui kedua salinan ketika menerbitkan rilis baru.

Route `limit` dan `update_preview_print` yang dulu ada pada kerangka Express dilepas karena tidak didaftarkan pada API PHP saat ini dan tidak dipanggil MgoApp yang diperiksa. Metode internalnya tetap tersedia dan sudah diuji, termasuk perilaku kolom yang belum diberikan berupa NULL. `test` tetap 404; koneksi server menggunakan action test_connection milik Auth.

Perbedaan yang disengaja: JSON versi berupa scalar nonkosong (misalnya string) ditolak sebagai format tidak valid dengan JSON 500 yang jelas; PHP akan mengalami kesalahan tipe karena Response mengharuskan array. Login tidak valid memakai JSON 401, tanpa redirect HTML.

Fixture pengujian memanggil kode SettingController PHP asli; hanya path hardcoded version.json yang dialihkan ke file sementara. Tidak ada file atau database production yang diubah. Binary dan override lokasi runner sama dengan pengujian modul sebelumnya.

## Hasil modul Order

Seluruh 17 action aktif selesai dari 18 deklarasi route PHP. `delete_order` menunjuk metode `delete` yang tidak ada pada OrderController PHP sekarang. Endpoint tersebut tetap 404 di Express; penghapusan nota tidak dihidupkan kembali dari kerangka lama. Arsip dan helper khusus Report diverifikasi ketika modul Report dimigrasikan.

- [x] Daftar order: interval tanggal Jakarta, pencarian, batas pelanggan per sistem, hak akses role, minimal satu kategori cocok untuk bagian produksi, initial operator/proses, pembayaran dan status terbaru.
- [x] Tambah/update order, nomorator OFFLINE/ONLINE beserta pergantian sesi, project awal, ID terenkripsi yang bisa dibaca PHP, operator sesuai toko, catatan pelanggan/operator dan pembatasan sesi catatan, proses beberapa order, history nama/nomor.
- [x] Preview harga melalui item_price/full_price_item memakai perhitungan yang sama dengan simpan item: PCS, M/M2, CM/CM2, DTF/DTF UV, MENIT, KG, bahan kiloan lama, tambahan ukuran TEKSTIL/KAOS, minimum PRINT UV, serta diskon desimal.
- [x] Varian dengan komponen, snapshot nota lama dan tarif menit lama, harga bertingkat produk/varian, promo per baris, paket finishing, konversi laser dan paket gabungan. Aturan/harga nota yang sudah dimulai tetap mengikuti snapshot sesuai PHP.
- [x] Tambah/edit/hapus item, penggabungan baris sesuai PHP, refresh harga bertingkat setelah perubahan jumlah, stok utama/finishing, stock tracking, pengembalian stok, minimum satu meter dan pembulatan total nota ke bawah per Rp500, serta status pembayaran setelah perubahan yang relevan.
- [x] Finishing terpisah mendukung luas maupun nota panjang lama. Hapus item lama tetap mengembalikan stok finishing ketika produk utama sudah dihapus.
- [x] Diskon baru bisa dihapus setelah seluruh referensi itemnya, termasuk migration_product_ids, tidak lagi dipakai. Transaksi, rollback dan pesan konflik mengikuti PHP.
- [x] Tujuan/proses maklun, validasi item/toko, reset proses ketika tujuan berubah, notifikasi masuk/perubahan proses, serta cache cabang sumber/tujuan setelah commit. Kompatibel ketika skema notifikasi atau kolom proses belum tersedia.
- [x] Cookie/sesi PHP dan JWT, pembatasan toko pada seluruh jalur order, form-data/JSON, metadata per request, koneksi transaksi bersama untuk model Order/Project/Payment dan dependensi harga.
- [x] Cache mengikuti jalur PHP, termasuk legacy item yang menunggu trigger dari klien. Penulis Center/Node memakai kunci cache bersama serta penggantian file atomik; trigger order mengikuti timezone Asia/Jakarta.
- [x] `npm run test:orders`: 122 perbandingan PHP-Express pada MariaDB sementara. Mencakup respons/status, database, cache, harga, stok, pembayaran, notifikasi, urutan tambah/edit/hapus, aturan yang sudah berubah di katalog, promo per baris, produk lama terhapus dan fallback skema.
- [x] Pemeriksaan tambahan: rollback kegagalan insert item/project/notifikasi; stale session dan akses lintas toko; satu stok terakhir hanya dipakai satu request; dua order bersamaan memperoleh nomorator berbeda. Regresi Produk juga lulus 40 perbandingan setelah dependensi harga ditambahkan.
- [ ] Uji MgoApp terpasang pada staging, termasuk nota lama dan alur operasional cabang, sebelum pengalihan production.

Perbedaan yang disengaja: transaksi juga melindungi jalur item/order lama yang dahulu menulis beberapa tabel tanpa transaksi. Order dan nomorator baru dibatalkan bila project awal gagal. Order dikunci sebelum perubahan item; stok dikunci sebelum pengurangan agar request bersamaan tidak memakai stok yang sama. Update/detail/catatan/proses/preview order lintas toko ditolak, dan operator untuk order baru harus berasal dari toko yang sama. Perubahan ini menutup akses/hasil parsial yang mungkin terjadi pada PHP lama.

NotificationController/model baru dalam tahap ini hanya menerjemahkan dependensi pembuatan notifikasi maklun, bukan endpoint daftar/dibaca atau seluruh tindakan Center. Tahap Notification tetap terbuka. Model Payment baru menyediakan koneksi transaksi terikat untuk status pembayaran; seluruh API pembayaran tetap menjadi tahap berikutnya. Model Order mempertahankan helper Report lama sampai tahap Report; helper arsip tidak dipanggil oleh action Order aktif.

Pengujian tidak membaca atau mengubah database production. SQL fixture hanya untuk instance sementara, bukan migrasi skema produksi. Instance MariaDB sementara dihentikan setelah runner selesai; folder uji dan artefak cache tetap tersedia pada direktori yang dicetak runner. Fixture PHP memanggil kode sumber asli dengan koneksi terisolasi.

## Hasil modul Payment

Dua action aktif selesai: `create_payment` dan `order_payment`. Deklarasi `update_payment` dan `delete_payment` pada routes.php menunjuk metode yang sudah tidak ada di PaymentController PHP; keduanya tetap 404 di Express. Kode aktivitas lama dan mutasi tanpa pembatasan toko dari kerangka Express tidak diaktifkan kembali.

- [x] Input nominal dan selisih pelunasan dihitung dalam satuan sen memakai BigInt, mengikuti helper uang PHP: maksimal 13 digit nominal dan 2 desimal, tanpa pemotongan dengan parseInt.
- [x] DP/pelunasan, pembayaran lebih, nominal nol/negatif/tidak valid, tagihan nol, paid dan is_lunas, label Rupiah serta keterangan proses mengikuti PHP. Total nota nol tetap bukan lunas pada order_payment.
- [x] Respons tambah pembayaran menyertakan payment_id, order_id, nominal desimal, metode/status dan tanggal Jakarta untuk cache/backup lokal MgoApp. Metode CASH/TF tetap mendukung variasi huruf besar/kecil yang diterima ENUM.
- [x] Seluruh metode model Payment dicocokkan, termasuk mutasi payment_id pada createPayment, lookup/jumlah, transfer, update status terakhir, dan hasil query tanpa perubahan. getPaymentsByDate tetap null karena sumber PHP juga belum mengimplementasikannya; tidak dibuat endpoint baru untuk fungsi itu.
- [x] Pembuatan pembayaran, rekap keuangan, saldo otomatis dan update proses Project memakai satu koneksi/transaksi. Project tetap dipertahankan bila prosesnya sudah berjalan, sesuai PHP.
- [x] Dependensi refreshFinance diterjemahkan pada FinanceRefreshController dan metode model Finance, dipakai bersama oleh Payment/Finance. Rumus pembagian pembayaran lama berdasarkan daftar order_id, omset OFFLINE/ONLINE, CASH/transfer, saldo sebelumnya, pemasukan lain, pengeluaran dan saldo akhir tetap sama.
- [x] Kompatibilitas data pembayaran lama yang memiliki beberapa ID order, termasuk lintas toko, ID tidak ditemukan dan bagian kosong; tahun baru/tahun kabisat, saldo negatif/kosong, serta pembaruan rekap berulang tanpa menggandakan saldo otomatis.
- [x] Cache orders/payments/finance diperbarui setelah commit, beserta trigger order. Bila cache gagal setelah pembayaran tersimpan, respons tetap berhasil dengan peringatan dan data pembayaran agar klien tidak mengulang transaksi.
- [x] Autentikasi cookie/sesi PHP dan JWT, pembatasan toko, USER biasa tetap boleh membayar, form-data/JSON/urlencoded; order_payment dibaca pada snapshot REPEATABLE READ yang sama.
- [x] `npm run test:payments`: 57 perbandingan langsung PHP-Express pada MariaDB terisolasi, mencakup respons/status, seluruh metode model, perubahan database/cache dan rekap Finance.
- [x] Pemeriksaan tambahan: pembayaran lintas toko ditolak, sesi toko lama ditolak, rollback ketika insert pembayaran/rekap/update project gagal, pelunasan bersamaan hanya tersimpan sekali, dan gangguan cache setelah commit tidak menghasilkan pembayaran ganda.
- [ ] Uji langsung bayar DP/lunas, daftar pembayaran dan backup lokal dari MgoApp terpasang di staging sebelum pengalihan production.

Perbedaan yang disengaja: nominal/tagihan dibaca setelah order dan cabang dikunci, sehingga dua permintaan pelunasan tidak sama-sama memakai sisa lama. Kegagalan refreshFinance tidak lagi diabaikan: seluruh transaksi pembayaran dibatalkan bila rekap/project gagal. PHP lama menulis beberapa tabel tanpa satu transaksi dan mengabaikan hasil gagal helper Finance. Order harus dimiliki toko pengguna; parameter store_id dari klien diabaikan. Metode selain CASH/TF ditolak sebelum query, tanpa bergantung pada skema ENUM/VARCHAR lama. Tanggal rekap mengikuti tanggal pembayaran yang sama agar tidak bergeser bila melewati tengah malam.

Helper Finance bersama mempertahankan hitungan float untuk pembagian pembayaran multiorder dan penyimpanan DECIMAL, mengikuti sumber PHP. Perhitungan input/selisih/label pembayaran memakai sen bilangan bulat. Endpoint keuangan, upload, pengeluaran, pemasukan dan sinkronisasi interval telah diperiksa pada tahap Finance di bawah. Helper wrapper refreshFinance tetap mengembalikan hasil gagal kepada pemanggil Finance lama; Payment memakai inti yang melempar error untuk rollback.

Tidak ada API baru, SQL migrasi production, atau perubahan MgoApp pada tahap ini. SQL fixture hanya dipakai database sementara; fixture PHP memanggil controller/model asli. Folder uji dipertahankan untuk pemeriksaan dan instance MariaDB dihentikan setelah runner selesai.

## Hasil modul Finance

Tujuh action aktif selesai: finance, expenditure_categories, create_income, create_expenditure, create_tf, delete_tf dan sync_finance. Empat deklarasi update/delete pemasukan/pengeluaran menunjuk metode yang tidak ada pada controller PHP saat ini; API tetap 404. Helper model internal tetap tersedia tanpa mengaktifkan kembali endpoint tersebut.

- [x] Respons rekap, kategori pengeluaran, omset produk/finishing, saldo, nominal desimal, tanggal Jakarta dan URL gambar dicocokkan dengan PHP. ID kategori tetap berupa string seperti query PHP. Fallback skema lama untuk track_stock dan harga bertingkat turut diuji.
- [x] Rumus refreshFinance bersama tetap sama. Pemasukan, pengeluaran dan sinkronisasi memakai koneksi transaksi yang sama dengan rekap; kegagalan membatalkan perubahan. Penguncian cabang mencegah saldo otomatis ganda saat permintaan bersamaan.
- [x] Upload bukti pemasukan transfer/pengeluaran mengikuti folder toko/tahun/bulan/tanggal, BASE_PATH_UPLOAD dan BASE_URL_UPLOAD; hapus transfer mendukung lokasi bertanggal maupun lokasi lama. Gambar baru dibersihkan bila simpan database gagal.
- [x] Cookie/sesi PHP dan JWT, pembatasan toko, form multipart/JSON serta izin diperiksa. delete_tf tetap dapat dipakai semua pengguna terautentikasi seperti PHP; action lain memerlukan ADMIN/MANAGER.
- [x] npm run test:finance: 49 perbandingan langsung PHP-Express pada MariaDB terisolasi, mencakup seluruh action aktif, metode model, respons, database/cache, upload HTTP nyata dan fallback skema.
- [x] Pemeriksaan tambahan: rollback sinkronisasi seluruh interval, pemasukan bersamaan, cache gagal setelah commit, file traversal/symlink, gambar tidak valid, serta akses lintas toko. Regresi npm run test:payments juga lulus 57 perbandingan.
- [ ] Uji langsung rekap, pemasukan/pengeluaran, transfer/gambar dan sinkronisasi dari MgoApp terpasang di staging.

Perbedaan yang disengaja: tanggal masukan divalidasi sebagai tanggal kalender YYYY-MM-DD, kegagalan rekap membatalkan transaksi, dan upload transfer tidak valid ditolak sebelum insert (PHP dapat menyimpan img kosong). Lookup/hapus transfer dibatasi toko, dan akses file dibatasi folder bukti. Bila cache gagal setelah commit, respons tetap berhasil dengan peringatan agar transaksi tidak diulang. Seluruh pengujian menggunakan database sementara; tidak ada SQL migrasi production atau perubahan MgoApp.

## Hasil modul Report

Seluruh 11 action aktif selesai: report, transactions_detail, all_detail_order, piutang, transactions_capture, order_analysis, omset_item, product_used, statistics, order_archive dan maklun. Endpoint activity dari kerangka Express lama dihapus karena sudah tidak tersedia di API admin PHP.

- [x] Model Report diterjemahkan lengkap: ringkasan pembayaran/penjualan/piutang, grafik, produk terpakai/tidak terpakai, transaksi/item/bukti/catatan, statistik operator dan query maklun. Pengolahan hasil tetap di controller, SQL di model.
- [x] DP, lunas/pelunasan, pembayaran lintas tanggal, rekap per tanggal dan metode CASH/TF mengikuti PHP. Data DP hanya ditambahkan pada daftar pelunasan, tanpa mengubah baris rekap harian.
- [x] Dependensi Order diperbarui untuk join varian dan nama bahan laser saat membaca detail laporan, serta fallback produk hilang ke judul item. Arsip tetap satu objek per order dengan daftar item.
- [x] MaklunReportController mengikuti tarif global produk/varian dan finishing; varian tanpa tarif menggunakan tarif produk. Label varian, deadline, proses, finishing terpisah, MENIT/KG/PCS/M/CM, ukuran tekstil serta format panjang lama ikut dibandingkan. Tarif global yang belum tersedia tetap nol seperti PHP.
- [x] Tanggal mengikuti Asia/Jakarta. Data laporan dibaca pada satu snapshot REPEATABLE READ dengan koneksi bersama agar bagian laporan tetap konsisten saat ada perubahan transaksi.
- [x] URL bukti memakai BASE_PATH_UPLOAD/BASE_URL_UPLOAD: lokasi bertanggal, lokasi lama dan gambar pengganti. Nama file yang mengandung traversal tidak dipakai untuk lookup.
- [x] Cookie/sesi PHP dan JWT, peran ADMIN/MANAGER, maklun untuk semua pengguna terautentikasi sesuai PHP, dan penolakan sesi toko lama diperiksa. Jenis nilai dari query prepare dan query teks PHP dipertahankan.
- [x] npm run test:reports: 106 perbandingan langsung terhadap sumber PHP pada MariaDB sementara, termasuk seluruh 27 metode model Report, helper Order, hasil kosong, pencarian, dua toko dan fallback skema sebelum varian/global/track_stock tersedia.
- [x] Regresi Order lulus 122 perbandingan; Finance lulus 49 perbandingan.
- [ ] Uji dashboard, transaksi, grafik, piutang, arsip, statistik dan maklun dari MgoApp terpasang di staging.

Rumus dan SQL agregasi lama dipertahankan, termasuk perilaku relasi payment.order_id lama dan batas tanggal statistik/pemakaian. Perubahan rumus laporan tidak dicampur dengan penerjemahan ini. Snapshot pembacaan serta pembatasan nama file merupakan perbaikan yang disengaja. Tidak ada perubahan database production atau MgoApp; SQL fixture hanya untuk database pengujian sementara.

## Hasil modul Meter

Seluruh 15 action PHP aktif diterjemahkan, termasuk meter_pakaian, meter_components, meter_pelengkap dan meter_finishing_pakaian yang belum ada pada kerangka Express. Alias meter_jersey/meter_finishing_jersey tetap memakai hitungan TEKSTIL. Endpoint meter_merchandise lama dihapus karena tidak ada lagi pada PHP.

- [x] Query meteran dipindahkan ke model Meter. Controller mengolah kelompok Outdoor, Indoor, Akrilik, Sublim, DTF/DTF UV, Laser, Cetakan, Pelengkap, bahan dan finishing Tekstil dengan struktur respons PHP.
- [x] Varian memakai snapshot jumlah/komponen nota dan nama master terhubung; nota tanpa varian tetap dihitung pada jalur lama. Helper productionRows beserta query ProductVariant, quantityRows/laserRows dan query ProductBundle telah diterjemahkan.
- [x] Akrilik PCS terpisah dari CM/CM2/M/M2. Luas CM dibagi 10.000 untuk total m2. DTF/DTF UV PCS dikelompokkan berdasarkan unit_type; total panjang dibulatkan 2 desimal. Bahan mendukung detail KG maupun luas dari varian, termasuk data lama sesuai PHP.
- [x] Konversi laser mencocokkan bahan, ukuran dan finishing; rasio dibulatkan ke atas per item, termasuk isi bundle. Aturan 25 produk = 2 print menghasilkan 12 menjadi 1, 25 menjadi 2 dan 26 menjadi 3; rasio 2 produk = 7/13 print juga dibandingkan langsung dengan PHP.
- [x] Autentikasi memakai middleware kompatibel cookie/sesi PHP dan JWT. Meteran tetap tersedia untuk seluruh pengguna terautentikasi. Pembacaan data memakai satu snapshot REPEATABLE READ, transaksi READ ONLY dan tanggal Asia/Jakarta.
- [x] npm run test:meters:local: 217 perbandingan PHP-Express pada db_lokal XAMPP sesuai process environment. Mencakup 15 endpoint di toko 5, 8, 14 dan 25 untuk 3-5 Desember 2026, interval kosong dan tanggal default; helper varian/bundle, ID order serta rasio print turut dibandingkan. Nilai bilangan pecahan dibandingkan dengan toleransi kecil untuk representasi float.
- [x] Runner lokal menolak target selain host lokal dan db_lokal; transaksi koneksi PHP/Express hanya membaca dan cache pengujian memakai direktori sementara. Tidak ada migrasi skema, INSERT/UPDATE/DELETE, atau perubahan data lokal dalam pengujian Meter.
- [x] Regresi Produk: 40 perbandingan; Order: 122 perbandingan, memakai database sementara terpisah agar pengujian mutasi tidak menulis ke db_lokal.
- [ ] Uji tampilan meteran dan ekspor langsung dari MgoApp terpasang di staging.

Rumus, kondisi data lama dan pembatasan kategori mengikuti sumber PHP saat ini. Tidak ada perubahan PHP, MgoApp atau skema production. Pengujian lokal ini memvalidasi data/skema yang tersedia; fallback pada skema yang tidak ada di db_lokal belum diuji secara terpisah. Helper yang baru mengembalikan hasil kosong dengan bentuk array PHP yang sama.

## Hasil modul Failure

Lima action tersedia: failure_reasons, failure, create_failure, update_failure_info dan delete_failure. Controller/routing Failure sebelumnya belum ada di Express; model lama diganti agar memakai failure_reason_ids dan varian sesuai PHP saat ini.

- [x] Daftar kegagalan menampilkan alasan master dan teks kompatibilitas aplikasi lama, operator/mesin, nama finishing, label varian, tanggal serta nilai kerugian dari harga global produk/varian dan finishing. Varian tanpa tarif memakai harga global produk.
- [x] Pembuatan menerima form-data/JSON, ID master atau teks lama. Teks desain/cetak/finishing tetap dicocokkan atau dibuat sebagai master; penyebab manual hanya disimpan di failure_cause_other dan tidak menambah checkbox.
- [x] Perhitungan harga dan kebutuhan stok memakai helper OrderItem yang sudah diterjemahkan. Produk dan finishing dikunci; simpan kegagalan, master alasan serta pengurangan stok berada dalam satu transaksi. Kegagalan stok membatalkan semuanya. Cache failures/products/finishings diperbarui setelah commit.
- [x] Ubah info dan hapus tetap tersedia untuk pengguna terautentikasi. Penghapusan tidak mengembalikan stok, mengikuti PHP. Ubah info ditambah pembatasan store_id; PHP lama belum membatasi toko pada query tersebut.
- [x] npm run test:failures: 8 perbandingan terarah PHP-Express atas respons/status serta isi database: daftar, master alasan, tambah dengan input lama/ID, tambah varian, varian salah, stok kurang, ubah info dan hapus. Tambahan assertion memeriksa isolasi toko serta penolakan tanpa autentikasi.
- [ ] Uji langsung formulir kegagalan dari MgoApp terpasang di staging.

Pengujian mutasi memakai database sementara; data db_lokal dan production tidak diubah. Sesuai permintaan, tidak menjalankan kembali seluruh regresi modul lain. Ini pengujian alur utama, bukan seluruh kombinasi input/skema lama. Tidak ada SQL migrasi production atau perubahan MgoApp.

## Hasil modul Stok Opname

Sembilan action aktif tersedia: global_stock, get_store_global_stock, get_other_store_stock, deliveries_global_stock, categories_global_stock, grouped_stock_global_stock, global_stocks_by_store, send_global_stock dan update_daily_global_stock. Routing/controller sebelumnya belum tersedia; model GlobalStock disesuaikan untuk query yang dipakai API admin saat ini.

- [x] Rekap per kategori/nama/varian/satuan, saldo awal/akhir, stok harian, rincian transfer dan daftar cabang mengikuti struktur PHP. Alias size/item_size tetap tersedia untuk aplikasi lama, termasuk fallback katalog sebelum kolom variant/unit_type tersedia.
- [x] Kuantitas dihitung dengan BigInt dalam satuan 1/10.000, lalu disimpan sebagai desimal 4 angka. Format, batas nilai dan penjumlahan mengikuti globalStockNumbers PHP.
- [x] Pengiriman memakai hubungan master jika tersedia dan tujuan manual untuk barang lama yang belum terhubung. Tidak membuat barang/kategori baru. Cabang dikunci berurutan, lalu barang dan riwayat pengiriman/stok harian diperbarui dalam satu transaksi.
- [x] Input stok harian manual ditambah jumlah pengiriman; input total aplikasi lama tidak boleh mengurangi bagian pengiriman. Saldo dihitung ulang sampai bulan berikutnya dengan opening_adjustment, lalu current_stock mengikuti saldo bulan terakhir.
- [x] Validasi cabang/barang, bulan/tanggal, satuan, master tujuan dan data harian ganda mengikuti PHP. Pengguna terautentikasi tetap dapat mengisi stok dan mengirim barang. CRUD katalog tetap di Center.
- [x] Cache kedua cabang diperbarui setelah pengiriman commit; gangguan cache menghasilkan peringatan sukses agar transaksi tidak diulang. Laporan dibaca pada satu snapshot READ ONLY; transaksi mutasi dimulai setelah validasi awal agar saldo tidak memakai snapshot lama saat menunggu kunci cabang.
- [x] npm run test:global-stocks: 12 perbandingan terarah PHP-Express atas respons/status dan perubahan database, mencakup 9 action, kirim desimal melalui master/manual, stok harian manual, saldo bulan berikutnya, penolakan total di bawah pengiriman dan master belum terhubung.
- [ ] Uji langsung tampilan, stok masuk/keluar dan pengiriman dari MgoApp terpasang di staging.

Pengujian mutasi memakai database sementara tanpa mengubah db_lokal/production. Tidak menjalankan regresi seluruh modul lain. Pengujian terarah belum mencakup seluruh kombinasi skema lama maupun permintaan serentak. Tidak ada SQL migrasi production atau perubahan frontend dalam tahap ini.

## Hasil modul Location

Dua action selesai: locations dan set_location. Pembacaan daftar tetap tersedia untuk semua pengguna terautentikasi; menyimpan lokasi hanya ADMIN/MANAGER dan selalu memakai store_id sesi.

- [x] Autentikasi diganti ke middleware kompatibel cookie/sesi PHP dan JWT. Input form-data/JSON didukung; koordinat 0, nilai kosong dan null dipertahankan sesuai PHP. Respons simpan menggunakan data array kosong.
- [x] Daftar lokasi mempertahankan tipe string query teks PHP. Seluruh metode model Location mengikuti hasil execute PHP, termasuk helper hapus internal tanpa menambah endpoint.
- [x] Penyimpanan memakai transaksi dan kunci cabang untuk mencegah baris awal ganda. Cache locations diperbarui setelah commit; kegagalan cache menghasilkan peringatan sukses agar penyimpanan tidak diulang. Location tidak mengubah sesi/login atau toko aktif.
- [x] npm run test:locations: 5 perbandingan terarah PHP-Express atas respons/status dan data: daftar, update, koordinat nol, insert pertama dan koordinat null. Izin USER ditolak saat menyimpan dan permintaan tanpa autentikasi juga diperiksa.
- [ ] Uji tampilan/pengaturan lokasi dari MgoApp terpasang di staging.

Pengujian memakai database sementara; tidak mengubah db_lokal/production. Transaksi/kunci cabang dan peringatan cache merupakan perbaikan yang disengaja. Tidak menjalankan ulang regresi seluruh modul lain atau menambahkan migrasi skema.

## Hasil modul Help dan Tutorial

Help menyediakan create_help dan helps dengan controller/model sendiri. Tutorial menyediakan tutorials tanpa autentikasi, sesuai PHP. Jalur Help lama pada UserController/model User dibersihkan; LegacyHelpRoutes diganti HelpRoutes. update_help_status tetap 404 karena tidak ada pada routing PHP saat ini; helper model status dipertahankan tanpa menambah API.

- [x] Daftar bantuan dibatasi user_id sesi, menyertakan answer dan picture_link. Pengiriman memakai user_id sesi, teks mengikuti strtoupper PHP, serta status selalu TERKIRIM. Input form-data/JSON dan respons array kosong tetap didukung.
- [x] Upload menerima JPG/JPEG/PNG/GIF/WebP, maksimal 5 MB, disimpan pada BASE_PATH_UPLOAD/image/help_center dan ditautkan dari BASE_URL_UPLOAD. File diteruskan tanpa kompresi, mengikuti PHP; gambar baru dibersihkan bila insert database gagal.
- [x] Tutorial diurutkan created_at DESC lalu id DESC, dengan seluruh kolom termasuk updated_at untuk cache aplikasi. video_url/thumbnail_url menggunakan BASE_URL_UPLOAD dan encoding nama file sesuai rawurlencode PHP; nama kosong menghasilkan null.
- [x] npm run test:help-tutorials: 6 perbandingan terarah PHP-Express untuk daftar bantuan, pengiriman tanpa gambar, daftar tutorial, upload PNG nyata lewat HTTP, penolakan ekstensi dan batas 5 MB. Respons/status dan isi database dibandingkan; akses publik tutorial, autentikasi bantuan serta endpoint usang 404 ikut diperiksa.
- [ ] Uji modal bantuan dan pemakaian cache/video tutorial langsung dari MgoApp terpasang di staging.

Tidak ada perubahan MgoApp, polling/cache baru atau migrasi skema production. Pengujian menggunakan database dan folder upload sementara; db_lokal/production tidak diubah. Tidak menjalankan ulang regresi seluruh modul lain. Pembersihan gambar setelah insert gagal merupakan perbaikan yang disengaja terhadap PHP.

## Hasil modul Dataset

check_update_dataset menerima autentikasi cookie/sesi PHP dan JWT, membaca dataset/trigger dari cabang sesi, dan mempertahankan pesan success serta format respons aplikasi lama.

- [x] Pembacaan file native asinkron dan paralel, tanpa cache memori permanen atau query database tambahan selain autentikasi. File hilang, JSON rusak, nilai bukan objek/array atau file tidak terbaca menghasilkan array kosong seperti PHP.
- [x] order_trigger hanya ditambahkan jika berisi data. File order kosong tidak menambah key kosong dan tidak menimpa trigger yang sudah tersimpan pada dataset. Header X-MGO-Store-ID dan versi notifikasi memakai hasil pembacaan yang sama, tanpa membaca dataset lagi.
- [x] Penulis Node tetap memakai file sementara dan rename, versi per modul meningkat, dan trigger order memakai tanggal Jakarta. Dataset selalu dibaca secara native oleh Node tanpa proses PHP.
- [x] npm run test:dataset: 7 perbandingan terarah PHP-Express atas body/status dan header: file hilang, dataset normal dengan trigger, trigger kosong, JSON rusak pada masing-masing file, nilai bukan objek, serta bridge shared lock PHP. Tambahan assertion memeriksa versi monoton, trigger baru, autentikasi dan penolakan sesi toko lama.
- [ ] Uji pembaruan cache otomatis dari MgoApp terpasang di staging.

Tidak menambah model/tabel Dataset, polling, API baru atau migrasi skema. Pengujian memakai database autentikasi dan folder cache sementara; db_lokal/production tidak diubah. Upload helper cache Center terbaru jika Center dan Express menulis ke folder yang sama; keduanya memakai kunci dan penggantian file atomik tanpa bridge PHP. Pengujian ini tidak menggantikan uji staging atau menggantikan pengujian Notification tersendiri.

## Pekerjaan aktif

**Produk, User, Store, Setting, Order, Payment, Finance, Report, Meter, Failure, Stok Opname, Location, Help, Tutorial, Dataset, Auth, dan Notification selesai pada tingkat implementasi serta uji integrasi.** Updater juga sudah dialihkan pada konfigurasi Express; berikutnya pengujian MgoApp terpasang. Belum ada pengalihan production; pengujian MgoApp terpasang tetap diperlukan.

## Hasil modul Auth

Lima action tersedia: login, desktop_login, session, logout dan test_connection. MgoApp memakai Auth Express jika VITE_API_BACKEND=express; konfigurasi php tetap memakai API lama. Respons login Express menambahkan sesi pengguna/toko serta token agar aplikasi tidak bergantung pada bootstrap cookie lintas domain.

- [x] Login desktop/mobile mengikuti PHP tanpa reCAPTCHA; browser memverifikasi reCAPTCHA. Pembatasan 10 percobaan akun dan 100 per IP selama 5 menit memakai file lokal proses server, tidak dibagikan otomatis antar instance/PHP.
- [x] Token baru terdaftar di database dan dicabut saat logout. Token JWT lama tanpa sid serta cookie/sesi PHP masih diterima untuk transisi; pencabutan native berlaku untuk token baru. Identitas, toko dan role diperiksa ulang.
- [x] Cookie bertanda tangan PHP tetap diterbitkan untuk action yang belum berpindah. LoginActivity mencatat sumber, IP dan administrator Kelola. IP proxy hanya dipercaya jika TRUST_PROXY berisi alamat proxy tepercaya.
- [x] Tiket Kelola Center disimpan sebagai hash, berlaku 120 detik dan dikonsumsi sekali melalui transaksi. Izin administrator serta pengguna/cabang diperiksa ulang saat dipakai.
- [x] npm run test:auth lulus 12 alur terarah pada database sementara: login/sesi/cookie, pencabutan logout, kompatibilitas cookie PHP, tiket dari PHP, pemakaian ulang/kedaluwarsa, peran produksi, log/IP dan pembatasan percobaan. Build Vite MgoApp lulus.
- [ ] Uji login/logout dan Kelola Center dari MgoApp terpasang di server staging.

Sebelum mengaktifkan Auth: jalankan migrations/auth.sql pada database bersama untuk menambahkan mgo_auth_sessions dan desktop_login_tickets; tidak mengubah tabel lama. Upload admin/functions/DesktopLoginTicket.php pada server PHP agar Center membuat tiket database. Tanpa tabel, PHP tetap memakai tiket file lama; tiket tersebut tidak dapat dipakai oleh Express pada server terpisah. Pasang JWT_SECRET dan ENCRYPTION_KEY (sama dengan PHP), direktori AUTH_STATE_PATH yang dapat ditulis, kemudian restart Express. Tabel login_activity perlu memiliki source dan administrator_id sesuai skema PHP saat ini.

SQL belum dijalankan pada db_lokal maupun production. PHP lama tidak dihapus atau dialihkan. Pengujian terarah ini belum mencakup reCAPTCHA Google langsung, proxy hosting nyata atau seluruh frontend terpasang.

## Hasil modul Notification

Dua action selesai: notifications (GET) dan read_notification (POST). MgoApp mengarahkannya ke Express jika VITE_API_BACKEND=express; konfigurasi php tetap memakai endpoint PHP.

- [x] Daftar dibatasi cabang sesi, 30 pesan per halaman dengan before_id/next_cursor. expected_store_id mencegah pembacaan cabang lama setelah Kelola/pindah sesi. Jumlah belum dibaca dan latest_id dihitung per cabang.
- [x] Judul/isi mengikuti master notification_types. Nama produk, cabang, administrator/pengguna serta nomor nota aktif/arsip diambil sekaligus per halaman; tidak ada query per pesan. Status aktif maklun dan tanggal order mengikuti PHP. Tanggal notifikasi dikirim dengan offset Jakarta +07:00.
- [x] Baca satu/semua dibatasi store_id sesi. Baca semua hanya sampai through_id agar pesan yang baru datang tetap belum dibaca. read_at yang sudah ada dipertahankan; seluruh akun dalam cabang berbagi status dibaca.
- [x] Cache notifications diperbarui sesudah perubahan dan respons membawa versi serta cabang. Kegagalan cache tidak membatalkan perubahan status yang sudah tersimpan. Mekanisme aktivitas/tab/focus dan popup MgoApp tetap dipakai tanpa polling baru.
- [x] Helper pembuatan maklun tetap tersedia untuk Order; centerChanged juga diterjemahkan sebagai helper internal tanpa route publik tambahan. Tindakan Center tetap dapat menulis melalui PHP pada tabel/cache bersama.
- [x] npm run test:notifications: 11 perbandingan terarah PHP?Express untuk respons/status dan database, termasuk pagination, pesan Center/arsip, baca satu/semua, validasi, isolasi cabang dan tabel belum tersedia. Assertion tambahan memeriksa timestamp Jakarta, versi cache, izin USER, pemakaian ulang dan pesan baru di atas through_id.
- [ ] Uji lonceng/popup dari aplikasi terpasang dengan notifikasi nyata lintas cabang.

Tidak menambah tabel, SQL migrasi, polling atau API pembuatan notifikasi publik. Tes memakai MariaDB/folder sementara dan tidak mengubah db_lokal/production. Gunakan helper cache Center terbaru untuk penguncian yang kompatibel dengan Node pada penyimpanan bersama.

## Realtime notifikasi melalui Ably

notification_realtime tersedia pada Express dan PHP dengan autentikasi sesi. Endpoint mengembalikan token JWT Ably 15 menit, clientId pengguna, dan hak subscribe hanya untuk channel cabang sesi; expected_store_id diperiksa. Tanpa ABLY_API_KEY, respons enabled:false mempertahankan alur biasa.

updateStoreCache mengirim sinyal cabang/versi saat modul notifications diperbarui sesudah commit. Node mengelompokkan pengiriman dalam 50 ms tanpa menahan respons API; PHP menggabungkan cabang dalam satu request HTTPS pada shutdown. Bridge PHP untuk cache menonaktifkan penerbit PHP agar tidak mengirim dua kali. Gangguan Ably tidak membatalkan transaksi/database. Tidak ada worker atau polling database. Socket.IO server lama dilepas.

MgoApp memuat SDK Ably setelah realtime diaktifkan server dan menjaga satu koneksi per sesi, menutupnya saat logout/pergantian cabang. Perubahan beruntun digabung 250 ms; reconnect/attach mengambil daftar terkini melalui cache. Pembaruan tetap memakai mekanisme aktivitas/tab saat realtime tidak tersedia.

Uji terarah notifications tetap lulus 11 perbandingan PHP?Express. Tambahan assertion memeriksa token kedua backend, masa berlaku, batas subscribe/cabang, penolakan tanpa sesi/cabang salah, batch/deduplikasi penerbit, bridge PHP tanpa kiriman ganda, serta gangguan pengiriman tanpa kegagalan cache. Alur koneksi/renewal/cleanup klien diuji dengan SDK tiruan; build Vite dan ESLint lulus. HTTPS publik Ably berhasil dari Node dan PHP lokal setelah CA XAMPP disiapkan. Pengujian live berikutnya berhasil menerima sinyal Express dan PHP Apache pada channel diagnostik tanpa mengubah database.

ABLY_API_KEY hanya di environment server PHP/Express, dengan ABLY_CHANNEL_PREFIX sama. Petunjuk pemasangan ada di README MgoApp dan .env.example. Tidak ada migrasi database tambahan; aplikasi PHP lama tetap dapat dipakai.

Perbaikan development Ably: gunakan @ably/pubsub-device v3 untuk akun MAU, dan tambahkan clientType=server pada publish HTTP agar server tidak dianggap pengguna anonim. HTTP 200/201 diterima sebagai sukses. PHP memakai HTTPS stream dengan verifikasi SSL bila cURL tidak tersedia; CA lokal dapat ditentukan lewat ABLY_CA_BUNDLE. Token/key lokal PHP dan Express harus dikonfigurasi pada environment masing-masing. MgoApi membaca process environment langsung.

Klien mencoba ulang saat focus/online jika konfigurasi awal belum aktif. Event dideduplikasi berdasarkan ID Ably, bukan urutan versi cache PHP/Express yang mungkin terpisah. Event realtime tetap menyegarkan lonceng ketika aplikasi tidak fokus. Tidak menambahkan polling periodik.

## Pengalihan updater ke Express

app_version sudah dipetakan pada routing MgoApp. Mode php tetap memakai endpoint PHP; mode express memakai API Express tanpa autentikasi sehingga pemeriksaan update tetap bisa berjalan sebelum login. Respons metadata Express memakai Cache-Control: no-store dan membaca file setiap request. Metadata bawaan saat pemeriksaan sama dengan PHP/production, versi 2.1.5; tidak menaikkan versi rilis.

Klien memilih EXE/APK/DEB sesuai platform dan tidak menggunakan EXE sebagai cadangan APK. Metadata versi/URL yang tidak valid atau installer platform yang belum tersedia tidak menampilkan prompt update. force_update=true serta min_required_version didukung; versi/catatan/minimum platform khusus memakai akhiran _mobile/_linux. Nama APK workflow disamakan dengan metadata yang dipakai pada rilis.

Validasi: endpoint production PHP/Express mengembalikan metadata identik; HEAD kedua installer Windows/Android pada GitHub mendapat HTTP 200. Rilis belum menyediakan DEB, sehingga tidak ditambahkan URL Linux fiktif. Uji terarah meliputi routing Express/PHP, 12 skenario updater klien, metadata publik/paritas PHP, perubahan file langsung, file rusak/hilang dan header cache; tidak menulis database atau menjalankan installer. Build Vite dan lint file yang diubah lulus.

Sumber metadata default MgoApi/src/controllers/version.json; APP_VERSION_FILE opsional harus menunjuk file yang dapat dibaca proses Express. Selama PHP lama masih dipakai, perbarui juga MgoAll/admin/controllers/version.json pada rilis berikutnya. Uji pemasangan installer penuh dari aplikasi terpasang tetap diperlukan saat rilis baru.


## Cache Express tanpa runtime PHP

Express memperbarui dataset, trigger order, dan membaca cache langsung melalui Node. `PHP_CACHE_HELPER` dan `PHP_BINARY` tidak dipakai lagi. Format JSON, versi monoton, notifikasi Ably, dan timezone Jakarta tetap dipertahankan.

Untuk folder cache yang dipakai bersama Center/aplikasi PHP lama, upload `MgoAll/admin/functions/cacheHelpers.php` terbaru terlebih dahulu, lalu deploy/restart Express. Helper Center memakai kunci yang sama dan mengganti JSON secara atomik, sehingga perubahan bersamaan tidak saling menimpa. `BASE_PATH_UPLOAD` kedua server tetap harus menunjuk penyimpanan bersama yang sama. Tidak ada SQL tambahan. Environment `PHP_CACHE_HELPER` dan `PHP_BINARY` lama boleh dihapus.

Kompatibilitas cookie/sesi lama tetap berupa pembacaan dan verifikasi JavaScript; bukan pemanggilan executable PHP. Center tetap aplikasi PHP tersendiri.

Validasi `npm run test:cache`: runtime Node tetap bekerja meskipun binary/helper PHP diarahkan ke lokasi tidak ada, 180 penulisan bersamaan oleh Node dan Center mempertahankan seluruh versi/trigger, pembaca selalu mendapat JSON lengkap, pergantian hari Jakarta dan pemulihan JSON rusak lulus. Tes memakai folder sementara, tanpa mengubah database.


## Daftar order realtime

Event `orders_changed` memakai channel cabang Ably dan koneksi MgoApp yang sudah ada. Sinyal dikirim setelah cache order/trigger diperbarui, termasuk item jalur lama, pembayaran dan proses project. Node menggabungkan event sejenis selama 50 ms; Center menggabungkannya pada akhir request. Sinyal tidak membuat notifikasi database/toast baru dan tidak membawa isi order.

MgoApp membatalkan versi cache setelah mutasi lokal berhasil, serta menerima sinyal lintas perangkat. Daftar aktif mengambil ulang dengan debounce 250 ms; tab tersembunyi menunggu aktivasi. Fokus/online/reconnect melakukan pemeriksaan tanpa polling berkala. Isi cache lokal ditandai kedaluwarsa untuk mempertahankan data offline/backup.

Deploy: upload kedua helper Center `admin/functions/cacheHelpers.php` dan `admin/functions/AblyNotifications.php`, deploy/restart Express, lalu build MgoApp baru. Tidak ada SQL atau perubahan key/capability Ably. Aplikasi lama tetap memakai respons/action yang sama. Validasi: pengujian frontend terarah, build Vite, serta tes Notification termasuk batch/isolation order Express dan antrean Center lulus; uji aplikasi terpasang lintas komputer tetap diperlukan.


## Pencabutan sesi dan penolakan cookie legacy

Fallback autentikasi cookie identitas PHP serta PHPSESSID dilepas dari middleware Express. Seluruh endpoint terlindungi memakai sesi JWT terdaftar, termasuk pengecekan kedaluwarsa, user aktif, cabang dan role. Endpoint session tidak lagi menerbitkan JWT dari cookie legacy. Cookie format lama tetap diterbitkan saat login untuk kebutuhan PHP; API PHP dan Kelola dari Center melalui tiket sekali pakai tetap tersedia.

Deploy/restart MgoApi saja; tidak ada SQL atau perubahan MgoApp. Pengguna yang sudah memiliki JWT sesi aktif tetap berjalan, sedangkan sesi yang hanya memakai cookie legacy/JWT tanpa sid harus login ulang. Logout mencabut sesi pemanggil tanpa mematikan sesi lain. Tidak menambahkan jalur bypass pada environment pengujian; fixture regresi memakai JWT dan record sesi server seperti aplikasi nyata.

Uji terarah Auth lulus: login/session lewat Bearer dan cookie JWT, cookie legacy tanpa JWT ditolak, JWT tanpa sid ditolak, replay setelah logout ditolak, sesi lain tetap aktif, sesi database kedaluwarsa ditolak, serta tiket Center dan rate limiter tetap berjalan. Pengujian memakai MariaDB sementara, bukan database production.


## Proteksi CSRF pada mutasi API

Middleware CSRF memeriksa POST/PUT/PATCH/DELETE pada `/api` sebelum parsing body. Origin wajib cocok persis dengan `ALLOWED_ORIGINS`; Origin asing atau `null` ditolak dengan HTTP 403 dan kode `CSRF_ORIGIN_DENIED`, termasuk pada login dan meskipun ada header X-Client-Type. Jika Origin tidak ada, autentikasi cookie memerlukan Referer dari origin yang diizinkan. Cookie tanpa kedua penanda tersebut ditolak. Request browser dengan Sec-Fetch-Site selain none tanpa asal terverifikasi juga ditolak.

Klien native dapat mengirim Bearer tanpa Origin; autentikasi JWT/sesi server tetap wajib pada endpoint terlindungi. Login native tanpa cookie dan tanpa metadata browser tetap tersedia. Origin Tauri/dev yang diizinkan berjalan seperti sebelumnya. GET/HEAD/OPTIONS tidak diubah, termasuk preflight CORS dan pemeriksaan update sebelum login.

Deploy/restart MgoApi. Periksa ALLOWED_ORIGINS pada environment hosting berisi origin frontend yang sebenarnya (scheme/host/port, tanpa wildcard/slash penutup). Tidak ada tabel, SQL, token CSRF baru di frontend, atau pembaruan aplikasi yang diperlukan untuk alur MgoApp saat ini. SameSite cookie tidak diubah karena kompatibilitas desktop/mobile.

Validasi: `npm run test:csrf` memeriksa origin palsu/null, subdomain peniru, Referer palsu/malformed, cookie tanpa asal, spoof header desktop, penolakan sebelum parsing JSON, metode mutasi, serta jalur Tauri/Referer/Bearer. `npm run test:auth` memverifikasi percobaan CSRF logout tidak mencabut sesi korban, login dari origin asing ditolak, cookie Tauri dan logout Bearer tanpa Origin tetap berfungsi. Pengujian memakai server/database sementara, bukan production.


## Pembaruan dependensi keamanan

Express tetap pada major 4, diperbarui ke 4.22.3; lockfile memakai body-parser 1.20.9, proxy-addr 2.0.8 dan qs 6.16.2. Sharp diperbarui ke 0.35.6. Nodemon development dipatok ke 3.1.11 untuk menghindari rantai minimatch rentan pada versi lebih baru; tidak memakai audit fix --force atau override lintas major. Audit production dan seluruh dependensi menunjukkan 0 temuan pada saat pemeriksaan.

Runtime minimal Node.js 20.9.0 sesuai kebutuhan Sharp; engine package sudah dicatat. Deploy package.json dan package-lock.json bersama perubahan, jalankan npm ci pada platform hosting lalu restart Express. Jangan menyalin node_modules Windows ke hosting Linux. Tidak ada SQL, perubahan response API atau kebutuhan pembaruan MgoApp.

Uji terarah lulus: kompresi JPEG/PNG/GIF, batas dimensi/ukuran dan penolakan gambar rusak, 15 alur autentikasi, perlindungan CSRF, serta 35 perbandingan Users termasuk upload multipart nyata. Pengujian memakai file dan database sementara.


## Pembatasan endpoint logo toko

Endpoint publik store_logo pada Express dan PHP hanya menerima path store/nama-file, dengan satu nama file langsung di image/store. Folder bukti transfer/pengeluaran, foto user dan bantuan tidak dapat dibaca melalui endpoint logo. Path traversal, backslash, null byte, alternate data stream, subfolder, array dan symlink yang keluar root ditolak. MIME tidak dikenal/non-gambar juga ditolak; PNG/JPEG/GIF/WebP/SVG/ICO dan nama logo dengan spasi tetap tersedia untuk aplikasi lama.

Deploy MgoApi/src/controllers/StoreController.js beserta update MgoAll/admin/controllers/StoreController.php lalu restart Express. Tidak ada SQL atau update frontend. Pembatasan ini berlaku pada endpoint store_logo; tidak mengubah pengaturan akses URL statis upload di hosting.

Validasi: 46 perbandingan Store PHP/Express lulus, mencakup logo valid lintas format dan kasus penolakan akses folder lain, file non-gambar, traversal, byte null, subfolder dan symlink. Pengujian memakai database/folder sementara, tanpa menyentuh file production.


## Respons error tanpa detail internal

Error handler Express tidak lagi mengirim pesan exception mentah. Error server dikembalikan dengan pesan umum; JSON rusak, body terlalu besar dan unggahan multipart tidak valid mendapat pesan/status yang terkontrol. Error sesudah header terkirim diteruskan tanpa mengirim JSON kedua. Pesan validasi bisnis tetap tersedia, sedangkan detail exception dicatat pada log server.

Controller Order menghapus prefix/pesan Debug dari exception internal, termasuk preview harga. Validasi preview tetap menampilkan pesan bisnis yang sesuai. Jalur upload User/Finance mempertahankan pesan validasi gambar yang ditentukan aplikasi, tetapi tidak meneruskan error filesystem/Sharp mentah sebagai BusinessError. Helper refreshFinance juga memakai pesan umum. Penghapusan bukti transfer tidak lagi mengembalikan dua path absolut pada data sukses; data menjadi array kosong, dan MgoApp yang ada hanya memeriksa success/message.

Deploy/restart Express; tidak ada SQL atau perubahan frontend. Kontrak success/message/data tetap digunakan. Perbandingan dengan PHP lama secara sengaja menormalkan prefix Debug pada validasi preview serta mengabaikan payload path diagnostik lama pada delete_tf.

Validasi lulus: 12 skenario error database/SQL/path buatan, Order/preview, upload User, Finance, JSON/multipart/ukuran, status HTTP dan logging; 122 perbandingan Order; 49 perbandingan Finance; serta kompresi gambar dan pemeriksaan format. Fixture item PHP lama menyimulasikan invalidasi cache yang sekarang dilakukan langsung oleh Express agar perbandingan cache mengikuti perilaku realtime terbaru. Pengujian memakai mock atau database/folder sementara, bukan production.


## Pembatasan data login sebelum parsing

Endpoint login dan desktop_login membatasi IP sebelum membaca body; batas akun tetap diperiksa setelah parsing. Batas tetap 100 percobaan per IP dan 10 per akun dalam 5 menit, dengan HTTP 429 serta Retry-After. Percobaan dengan format salah atau data terlalu besar juga dihitung pada batas IP.

Login menerima JSON, form URLencoded dan multipart tanpa file. Maksimal 8 field, nama field 100 byte dan nilai field 8 KiB; JSON/form dibatasi 64 KiB, begitu pula Content-Length jika tersedia. Multipart tanpa Content-Length tetap dibatasi jumlah field/part dan ukuran setiap field. File, nilai bersarang dan field ganda ditolak. Pembatasan khusus login ini tidak mengubah parsing endpoint order/upload lain.

Deploy/restart Express; tidak ada SQL, environment baru atau pembaruan MgoApp yang diperlukan. Validasi: test:auth-requests memeriksa format login/handoff, batas ukuran/jumlah, penolakan file, request chunked, format rusak dan pembatasan IP sebelum parser. test:auth memeriksa 15 alur autentikasi pada database sementara.

Validasi input Auth dipisahkan ke `src/requests/LoginRequest.js` dan `DesktopLoginRequest.js`. LoginRequest menormalkan input dan memeriksa reCAPTCHA; DesktopLoginRequest memeriksa format tiket Center. Controller tetap menangani autentikasi database dan sesi, sedangkan pembatasan body/IP tetap di middleware. Pesan dan status respons dipertahankan, termasuk HTTP 200 untuk kegagalan reCAPTCHA pada kontrak login lama. Tidak ada perubahan route atau frontend.


## Pengalihan halaman Center ? kelompok 1

MgoAll Center sekarang memakai `center/functions/centerApi.php` untuk login/logout, sesi, dashboard, akses administrator, aktivitas login dan helpdesk. Bagian ini tidak membuka koneksi mysqli. Sesi administrator diverifikasi ulang melalui Express sebelum membuka halaman/aksi Center, termasuk memperbarui access untuk halaman PHP yang belum dialihkan. Sidebar memakai identitas sesi API. Sesi lama perlu login ulang sekali.

Konfigurasi PHP MgoAll memakai `CENTER_API_URL` di environment PHP atau `.env` root MgoAll (contoh di `center/.env.example`). Default lokal `http://127.0.0.1:5000/api/center`, hosting `https://api.mgood.my.id/api/center`. Token tidak diteruskan ke HTML, URL atau JavaScript. reCAPTCHA diperiksa Express, sedangkan site key dan CSRF form tetap di Center. Tidak meneruskan header IP dari browser sebagai IP tepercaya.

Sebelum upload Center: deploy Express dengan route Center, jalankan `migrations/center-auth.sql` di database hosting, dan pastikan `CENTER_ORIGINS` (atau fallback `CENTER_ORIGIN`) serta reCAPTCHA Express sesuai domain Center. Tabel sesi sudah disiapkan di db_lokal; database hosting tidak diubah dari workspace. PHP memerlukan cURL; TLS tetap diverifikasi, opsional `CENTER_API_CA_BUNDLE` untuk XAMPP.

GET yang sama digunakan ulang hanya selama satu request halaman. POST tidak diulang otomatis dan tidak kembali menjalankan query PHP bila API gagal. Respons 401 meminta login ulang; API terputus/error memberi pesan terkontrol. Form jawaban/status helpdesk dan penyimpanan izin memeriksa CSRF sebelum menghubungi Express.

Validasi tambahan: `node center/tests/api.cjs` dari MgoAll menguji login, lima halaman, izin berubah, CSRF, logout, sesi kedaluwarsa, JSON tidak valid dan error API menggunakan server HTTP tiruan tanpa query database. `npm run test:center` tetap lulus 47 pemeriksaan dengan Express asli dan MariaDB sementara. Sintaks PHP diperiksa. Kelompok 1 selesai; pengalihan kelompok berikutnya dicatat di bawah.


Login Center production memerlukan secret reCAPTCHA di environment Express, bukan hanya PHP. `RECAPTCHA_SITE_KEY` pada halaman PHP dan `RECAPTCHA_SECRET_KEY` pada Express memakai pasangan v3 yang sama dengan website. Tidak memakai variabel khusus Center. Alias lama `RECAPTCHA_SECRET` tetap didukung jika `RECAPTCHA_SECRET_KEY` kosong. Restart/redeploy Express setelah mengganti environment. Kegagalan konfigurasi, token, domain dan verifikasi dibedakan dari kegagalan username/password tanpa menampilkan kunci atau token. Validasi `node tests/center-recaptcha.cjs`: 10 skenario dengan respons Google tiruan.


## Pengalihan halaman Center ? kelompok 2

Halaman users, stores, orders, order, transactions dan finance sekarang mengambil data melalui Express. Lima controller PHP menjadi adapter pembacaan; query dan mutasi PHP lama pada kelompok ini dihapus. Aksi CRUD user/toko, pindah/migrasi user, impor katalog toko, tiket MgoDesktop, item/diskon/catatan/maklun order, pembayaran serta pengeluaran/pemasukan diteruskan ke API. Kelompok lain masih memakai PHP.

Dua endpoint baca ditambahkan: `GET /api/center/stores/options` (daftar toko sesuai akses; all=1 hanya pilihan nama/ID tujuan maklun), dan `GET /api/center/stores/:storeId/orders/:orderId/overview` (header order, pembayaran, jumlah terbayar, kategori dan pilihan tujuan maklun). Detail memeriksa kepemilikan order dan cakupan toko. API pencarian produk/varian/finishing/harga paket/konversi yang sudah tersedia juga dipakai dropdown form order, tanpa menjalankan ProductController PHP.

`center/functions/centerManagement.php` menghubungkan aksi halaman ke route Express, mempertahankan flash/redirect form, respons JSON, respons OK untuk tiga aksi user dan tautan order terenkripsi. Semua mutasi memeriksa CSRF, termasuk request AJAX. Toko sumber dibawa terpisah dari tujuan maklun; aksi keuangan pada tampilan semua cabang membawa store_id setiap baris. Aksi maklun di halaman maklun lama juga memakai penghubung ini, sedangkan pembacaan laporan maklun tetap kelompok 5.

Foto user/logo dikirim dari temporary upload PHP ke Express memakai multipart cURL; validasi dan penyimpanan gambar dilakukan Express. Token Bearer tidak diberikan ke browser. Tidak ada fallback query/mutasi PHP dan tidak mengulangi POST jika API gagal. Peringatan cURL PHP 8.5 yang dapat merusak JSON juga dihilangkan. Rumus refreshFinance tidak diubah.

Deploy/restart MgoApi lebih dahulu, lalu upload MgoAll Center. Tidak ada SQL atau environment baru untuk kelompok 2. Validasi: `npm run test:center-management` lulus 57 pemeriksaan dengan Express/MariaDB sementara; fixture PHP sekarang memeriksa adapter HTTP. `node center/tests/api.cjs` di MgoAll memeriksa render 11 halaman, sintaks JavaScript hasil render, scope route, CSRF, unggahan foto, sesi, dan respons error melalui server API tiruan. Sintaks PHP dan diff diperiksa. Berikutnya kelompok 3: produk, varian, harga paket, konversi print laser dan paket gabungan.


## Pengalihan halaman Center ? kelompok 3 sampai 6

Seluruh halaman dan aksi Center sekarang memakai `/api/center` melalui adapter HTTP PHP. Controller PHP tersisa hanya mengambil data API untuk template; tidak membuka mysqli atau menjalankan query/mutasi database. Pengolahan produk/varian/paket/promo/konversi, global produk/finishing, stok/master/migrasi/CSV, aktivitas/archive, maklun, produksi/analisis/piutang, tutorial dan checklist berada di Express. Controller migrasi stok PHP lama yang tidak dipanggil dihapus. File konfigurasi koneksi PHP lokal boleh tetap ada, tetapi tidak dipanggil Center.

Form POST membawa CSRF sesi, AJAX memakai helper centerFetch dengan header CSRF; pilihan store dan filter redirect dipertahankan. JSON checklist/foto tetap menyediakan ID/URL pada tingkat teratas seperti halaman lama. Hapus produk/finishing tetap merespons OK untuk kompatibilitas tampilan. Upload CSV/foto/video diteruskan memakai CURLFile dari temporary upload PHP; CSV ekspor diteruskan sebagai unduhan mentah. Secret/token tidak diletakkan pada browser. API `/context` hanya mencari toko berdasarkan ID kategori/produk/finishing dengan parameter terikat, lalu memeriksa akses administrator sebelum mengembalikan store_id.

Deploy/restart MgoApi dahulu, kemudian MgoAll Center. Tidak ada SQL atau environment baru. Pengujian: 83 katalog/konteks toko dengan MariaDB sementara; 21 global, 22 stok dan 28 operasional memakai db_lokal dengan rollback dan cache/realtime dimatikan. Render 20 halaman/tab diuji melalui PHP dan Express pada database lokal, termasuk sintaks JavaScript/JSON di HTML. Pengujian adapter HTTP memeriksa rute simpan kelompok 3?6, CSRF dan kompatibilitas respons. Pemeriksaan sintaks PHP dan diff juga lulus. Pengujian ini belum menggantikan pengecekan setelah upload hosting.


## Lampiran maklun per order ? Google Drive

Lampiran terikat order_id, tidak pada order_item_id. MgoApp menyediakan File Maklun di detail order, laporan detail transaksi, dan setiap kelompok order pada Maklun Masuk/Keluar. Pengelompokan tabel hanya tampilan; update proses, harga dan ekspor tetap per item seperti sebelumnya. Cabang asal dapat upload/hapus; cabang tujuan yang masih memiliki item maklun pada order hanya dapat melihat/unduh. Tidak ada akses publik Google Drive.

Sebelum aktivasi hosting:
1. Jalankan migrations/order-maklun-files.sql pada database MGO (lokal db_lokal sudah disiapkan).
2. Isi GOOGLE_DRIVE_CLIENT_ID dan GOOGLE_DRIVE_CLIENT_SECRET pada environment Express. Jangan simpan credential asli di GitHub/MgoApp.
3. Authorized redirect URI pada OAuth Web application: https://api.mgood.my.id/api/drive/callback. GOOGLE_DRIVE_REDIRECT_URI harus sama persis. Untuk lokal daftarkan callback lokal tersendiri.
4. Deploy Express, Center, kemudian build aplikasi baru. Login Center akses ALL, buka Google Drive lalu Hubungkan Google Drive. Pilih akun penyimpanan pusat dan beri izin. Semua cabang memakai koneksi pusat ini tanpa login Google sendiri.
5. Jika OAuth consent masih Testing, tambahkan email akun pusat sebagai test user; refresh token Drive dalam mode Testing dapat kedaluwarsa dalam 7 hari. Gunakan status publikasi yang sesuai sebelum production.

Refresh token disimpan terenkripsi AES-GCM pada mgo_drive_connection dengan kunci diturunkan dari JWT_SECRET; nilai JWT_SECRET perlu tetap stabil. State OAuth sekali pakai berlaku 10 menit; callback tidak dicatat oleh access logger. Scope drive.file hanya untuk file/folder yang dikelola integrasi. Gunakan akun Drive yang sama saat menghubungkan ulang agar file lama tetap dapat diakses.

Drive menyimpan folder MGO Maklun / ORDER-{order_id}. Upload maksimal 500 MB per file menggunakan sesi resumable langsung MgoApp ke Google, potongan 8 MB. Unggahan terputus dapat dilanjutkan dengan memilih file yang sama; sesi upload Google memiliki masa berlaku. Express memeriksa ID, ukuran aktual dan appProperties order sebelum status ready. Unduhan privat melalui streaming Express (tanpa menyimpan file di disk hosting), sehingga trafik unduhan tetap melewati hosting. Lampiran tidak otomatis dihapus saat order dihapus; belum ada kebijakan retensi otomatis.

Validasi kode: npm run build pada MgoApp, node tests/maklun-files.cjs (otorisasi asal/tujuan, validasi, upload/resume, verifikasi complete dan hapus dengan Drive/DB tiruan), serta sintaks PHP dan pemeriksaan format. Koneksi OAuth dan upload Google asli belum diuji karena credential/izin akun belum dipasang. Acuan: https://developers.google.com/workspace/drive/api/guides/manage-uploads dan https://developers.google.com/identity/protocols/oauth2/web-server .


Perbaikan UI lampiran: memilih file hanya menyiapkan pilihan; pengguna menekan Upload File untuk mulai mengirim. Laporan maklun membawa jumlah file siap dan unggahan tertunda per order melalui satu query agregasi untuk seluruh order dalam hasil laporan. Cabang tujuan tidak menerima hitungan unggahan tertunda. MgoApp menampilkan File Maklun (jumlah) / Belum ada file, dan memperbarui hitungan lokal setelah upload/hapus tanpa memuat ulang semua laporan. Endpoint dan izin upload tetap untuk cabang asal. Tidak ada SQL/env baru; perlu deploy Express dan build MgoApp terbaru.


## Konflik payment ketika menyimpan item order

updateLastStatusPayment memakai UPDATE satu tabel berdasarkan order_id dengan ORDER BY date DESC, payment_id DESC LIMIT 1. Tidak lagi membaca payment melalui derived subquery pada UPDATE yang sama; tanggal pembayaran yang sama diputuskan oleh payment_id terbesar. Hasil perhitungan total dan DP/LUNAS tetap memakai rumus yang ada.

Transaksi OrderController mengulang seluruh callback database maksimal 3 percobaan hanya untuk ER_CHECKREAD/1020 atau ER_LOCK_DEADLOCK/1213 pada tahap kerja, setelah rollback berhasil. Item controller dan koneksi dibuat ulang per percobaan; cache/realtime/response tetap dikirim setelah commit berhasil. Kegagalan commit, koneksi, validasi dan rollback tidak dicoba ulang. Tidak mengubah isolasi global atau skema database.

Validasi: node tests/order-transaction-retry.cjs memeriksa batas retry, rollback, saldo stok/item tidak terakumulasi, kegagalan commit/koneksi dan SQL pembayaran terakhir; test:payments membandingkan 57 skenario dan test:orders membandingkan 122 skenario PHP/Express pada database sementara. Deploy/restart MgoApi; tidak perlu SQL atau build MgoApp.
