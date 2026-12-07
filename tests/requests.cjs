const assert = require('node:assert/strict');
const Payment = require('../src/requests/PaymentRequest');
const Finance = require('../src/requests/FinanceRequest');
const Report = require('../src/requests/ReportRequest');
const Meter = require('../src/requests/MeterRequest');
const Failure = require('../src/requests/FailureRequest');
const Reason = require('../src/requests/FailureReasonRequest');
const { dateTime } = require('../src/utils/orderValues');

const invalid = (work, message) => assert.throws(work, { business: true, message });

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
console.log(
    'PASS: request pembayaran, nominal/tanggal keuangan, filter laporan/meteran, kegagalan dan alasan legacy.'
);
