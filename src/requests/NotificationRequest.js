const BusinessError = require('../utils/BusinessError');

const integer = (value, min = 1) => {
    if (
        !['string', 'number'].includes(typeof value) ||
        !/^[+-]?(?:0|[1-9][0-9]*)$/.test(String(value).trim())
    )
        return null;
    const number = Number(value);
    return Number.isSafeInteger(number) && number >= min ? number : null;
};

function fail(message, status = 400) {
    const error = new BusinessError(message);
    error.status = status;
    throw error;
}

function store(store, expected) {
    if (!integer(store)) fail('Sesi toko tidak valid.', 403);
    if (integer(expected) !== Number(store)) fail('Sesi toko berubah. Muat ulang notifikasi.', 403);
}
function beforeId(query) {
    const before = integer(query.before_id ?? 0, 0);
    if (before === null) fail('Halaman notifikasi tidak valid.');
    return before;
}
function read(storeId, body) {
    store(storeId, body.store_id);
    const all = body.all === '1',
        id = integer(body[all ? 'through_id' : 'id']);
    if (!id) fail('Pilih notifikasi yang akan dibaca.');
    return { all, id };
}
function realtime(storeId, query) {
    return String(query.expected_store_id) === String(storeId);
}

module.exports = { store, beforeId, read, realtime };
