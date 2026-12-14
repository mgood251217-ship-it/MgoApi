const assert = require('node:assert/strict');
const Payment = require('../src/requests/PaymentRequest');
const Finance = require('../src/requests/FinanceRequest');
const Report = require('../src/requests/ReportRequest');
const Meter = require('../src/requests/MeterRequest');
const Failure = require('../src/requests/FailureRequest');
const Reason = require('../src/requests/FailureReasonRequest');
const Stock = require('../src/requests/GlobalStockRequest');
const Location = require('../src/requests/LocationRequest');
const Notification = require('../src/requests/NotificationRequest');
const Help = require('../src/requests/HelpRequest');
const GlobalCatalog = require('../src/requests/center/GlobalCatalogRequest');
const { dateTime } = require('../src/utils/orderValues');

const invalid = (work, message) => assert.throws(work, { business: true, message });

assert.deepEqual(GlobalCatalog.parseOptions('{"MODEL":"SATU"}'), { MODEL: 'SATU' });
assert.deepEqual(GlobalCatalog.parseOptions({ MODEL: 'SATU' }), { MODEL: 'SATU' });
invalid(() => GlobalCatalog.parseOptions('{"MODEL":'), 'Pilihan varian tidak valid.');

assert.equal(Payment.validateCreate({ order_id: '101' }), 101);
for (const order_id of [0, '01', [], '1 OR 1=1'])
    invalid(() => Payment.validateCreate({ order_id }), 'Order tidak ditemukan');
assert.equal(Payment.nominal({ nominal: '5000.20' }), 500020n);
assert.equal(Payment.method({ payment_method: 'tf' }, false), 'tf');
assert.equal(Payment.method({ lunas_method: 'CASH', payment_method: 'invalid' }, true), 'CASH');
invalid(() => Payment.method({ payment_method: [] }, false), 'Metode pembayaran tidak valid.');
invalid(() => Payment.validateNominal(0n, true), 'Sudah Lunas');
invalid(() => Payment.validateNominal(null, false), 'Nominal Invalid');
Payment.validateNominal(1n, false);

assert.deepEqual(
    Finance.input({ nominal: '5000.20', date: ' 2024-02-29 ', information: ' kas ' }),
    {
        amount: '5000.20',
        date: '2024-02-29',
        info: 'KAS',
    }
);
for (const date of ['2025-02-29', '2026-13-01', [], null])
    invalid(() => Finance.dateOnly(date), 'Tanggal tidak valid.');
invalid(
    () => Finance.input({ nominal: '5000.201', date: '2026-12-07' }),
    'Nominal harus berupa angka dengan maksimal 2 angka desimal.'
);
invalid(
    () => Finance.input({ nominal: 1, date: '2026-12-07', information: [] }),
    'Keterangan tidak valid.'
);
const query = { start_date: '2026-12-01', end_date: '2026-12-05', search: 'nota' };
assert.deepEqual(Report.dateRange({ query }), {
    startDate: '2026-12-01 00:00:00',
    endDate: '2026-12-05 23:59:59',
    search: 'nota',
});
assert.deepEqual(Meter.range({ query }), ['2026-12-01 00:00:00', '2026-12-05 23:59:59']);
const today = dateTime().slice(0, 10);
assert.deepEqual(Meter.range({ query: {} }), [today + ' 00:00:00', today + ' 23:59:59']);
assert.equal(Report.dateRange({ query: { start_date: '' } }).startDate, ' 00:00:00');
assert.deepEqual(Finance.interval({}), { start: today, end: today });

const failure = Failure.validateCreate(
    {
        product_id: 10,
        quantity: 2,
        failure_reason_ids: ['1', 1, 2],
        failure_print: ['Salah cetak'],
    },
    8
);
assert.equal(failure.store_id, 8);
assert.deepEqual(failure.failure_reason_ids, [1, 2]);
assert.equal(failure.failure_print, 'Salah cetak');
invalid(() => Failure.validateCreate([], 8), 'Data kegagalan tidak valid.');
invalid(
    () => Failure.validateCreate({ product_id: 10, quantity: 0 }, 8),
    'Pilih produk dan isi jumlah lebih dari 0.'
);
invalid(
    () => Failure.validateCreate({ product_id: 10, product_variant_id: [] }, 8),
    'Data product_variant_id tidak valid.'
);
assert.equal(Reason.name(' salah   cetak '), 'salah cetak');
for (const name of ['x'.repeat(256), 'salah\u0000cetak'])
    invalid(
        () => Reason.name(name),
        'Nama alasan kegagalan tidak valid atau melebihi 255 karakter.'
    );
assert.deepEqual(Stock.daily({ date: '2024-02-29', stock_in: '1.2345', stock_out: '0' }), {
    date: '2024-02-29',
    mode: 'total',
    incoming: 12345n,
    outgoing: 0n,
});
invalid(
    () => Stock.daily({ date: '2026-12-07', stock_in: '-1', stock_out: '0' }),
    'Stok masuk dan keluar harus berupa angka 0 atau lebih, maksimal 4 angka desimal.'
);
invalid(
    () => Stock.daily({ date: '2025-02-29', stock_in: 0, stock_out: 0 }),
    'Tanggal atau jenis pembaruan stok tidak valid.'
);
assert.equal(Stock.send({ global_stock_id: '1', qty: '0.0001', date: '2026-12-07' }).quantity, 1n);
invalid(
    () => Stock.send({ global_stock_id: '1', qty: '0.00001', date: '2026-12-07' }),
    'Jumlah pengiriman harus berupa angka lebih dari 0, maksimal 4 angka desimal.'
);
invalid(
    () => Stock.month({ query: { month: '2026-13' } }),
    'Bulan tidak valid. Gunakan format YYYY-MM.'
);
assert.deepEqual(Location.input({ user: { store_id: 8 }, body: { latitude: 0 } }), {
    store_id: 8,
    latitude: 0,
    longitude: null,
});
assert.deepEqual(Notification.read(8, { store_id: '8', all: '1', through_id: '10' }), {
    all: true,
    id: 10,
});
assert.deepEqual(Notification.read(8, { store_id: '8', all: 1, id: '10' }), { all: false, id: 10 });
assert.equal(Notification.beforeId({}), 0);
invalid(() => Notification.beforeId({ before_id: -1 }), 'Halaman notifikasi tidak valid.');
assert.throws(() => Notification.read(8, { store_id: '14', id: 10 }), {
    business: true,
    status: 403,
    message: 'Sesi toko berubah. Muat ulang notifikasi.',
});
assert.equal(Notification.realtime(8, { expected_store_id: '08' }), false);
assert.equal(Notification.realtime(8, { expected_store_id: '8' }), true);
assert.equal(Help.picture(undefined), null);
assert.equal(Help.picture({ originalname: 'gambar.PNG', size: 100 }), 'png');
invalid(
    () => Help.picture({ originalname: 'file.exe', size: 100 }),
    'Format gambar tidak didukung.'
);
invalid(
    () => Help.picture({ originalname: 'gambar.png', size: 5 * 1024 * 1024 + 1 }),
    'Ukuran gambar maksimal 5MB.'
);
assert.equal(
    Help.input({ user: { user_id: 1 }, body: { subject: ' gambar ' } }, null).subject,
    'GAMBAR'
);
console.log(
    'PASS: request pembayaran/keuangan, laporan/meteran, kegagalan, stok, lokasi, notifikasi dan bantuan.'
);
