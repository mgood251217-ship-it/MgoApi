# Akun dan data demo lokal

Data ini dibuat untuk database lokal `mgo_app` oleh perintah:

```bash
npm run seed:demo
```

Seed dapat dijalankan ulang. Script hanya mengizinkan host lokal (`localhost`, `127.0.0.1`, atau `::1`) dengan nama database `mgo_app`. Jangan mengubah guard tersebut untuk menjalankan seed ke database production.

## Akun login MgoApp

Semua akun berikut memakai password demo yang sama: `Demo123!`.

| Cabang | Username | Role |
| --- | --- | --- |
| MGo Demo | `demo` | ADMIN |
| MGo Demo | `produksi` | PRODUKSI |
| MGo Demo | `setting` | SETTING |
| MGo Demo | `online` | ONLINE |
| MGo Cabang Bandung | `bandung` | ADMIN |
| MGo Cabang Cimahi | `cimahi` | ADMIN |

## Akun MgoCenter

- Username: `center.demo`
- Password: `Demo123!`
- Akses: `ALL`

## Catatan

- Akun dan password ini hanya untuk development lokal. Jangan gunakan di production.
- Menjalankan seed memperbarui data demo dengan ID tetap dan mengatur ulang password akun demo ke `Demo123!`.
- Seed menambahkan contoh cabang, produk, varian, paket, maklun, stok global/opname, transfer, order, notifikasi, dan aktivitas. Data lain yang tidak dikelola seed tidak dihapus.
- Rahasia koneksi tetap disimpan di `.env`; jangan menaruh isi `.env` di dokumentasi atau Git.
