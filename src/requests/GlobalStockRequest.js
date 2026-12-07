const N = require('../utils/globalStockNumbers');
const BusinessError = require('../utils/BusinessError');
const { dateTime } = require('../utils/orderValues');

function fail(message) {
    const error = new BusinessError(message);
    error.status = 400;
    throw error;
}

function positive(value) {
    return ['string', 'number'].includes(typeof value) &&
        /^\+?[1-9]\d*$/.test(String(value).trim()) &&
        Number.isSafeInteger(Number(value))
        ? Number(value)
        : 0;
}

function month(req) {
    const value = req.query.month ?? dateTime().slice(0, 7);
    if (
        typeof value !== 'string' ||
        !/^\d{4}-(0[1-9]|1[0-2])$/.test(value) ||
        Number(value.slice(0, 4)) < 1000
    )
        fail('Bulan tidak valid. Gunakan format YYYY-MM.');
    return value;
}

function validDate(value) {
    return (
        typeof value === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(value) &&
        Number(value.slice(0, 4)) >= 1000 &&
        !Number.isNaN(Date.parse(value + 'T00:00:00Z')) &&
        new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value
    );
}

function daily(body) {
    const date = body.date ?? '',
        mode = body.stock_mode ?? 'total';
    const incoming = N.units(body.stock_in ?? '', true),
        outgoing = N.units(body.stock_out ?? '', true);
    if (incoming === null || outgoing === null || incoming < 0n || outgoing < 0n)
        fail('Stok masuk dan keluar harus berupa angka 0 atau lebih, maksimal 4 angka desimal.');
    if (!validDate(date) || !['manual', 'total'].includes(mode))
        fail('Tanggal atau jenis pembaruan stok tidak valid.');
    return { date, mode, incoming, outgoing };
}
function send(body) {
    const id = positive(body.global_stock_id),
        destinationInput = body.to_global_stock_id ?? null,
        automatic = body.stock_destination_mode === 'global',
        quantity = N.units(body.qty, true),
        date = body.date ?? '';
    if (quantity === null || quantity <= 0n)
        fail('Jumlah pengiriman harus berupa angka lebih dari 0, maksimal 4 angka desimal.');
    if (!validDate(date)) fail('Tanggal pengiriman tidak valid. Gunakan format YYYY-MM-DD.');
    if (!id) fail('Pilih barang pengirim yang valid.');
    return { id, destinationInput, automatic, quantity, date };
}

module.exports = { positive, month, daily, send };
