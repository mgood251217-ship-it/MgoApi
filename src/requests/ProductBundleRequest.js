const BusinessError = require('../utils/BusinessError');

function validate(bundle) {
    if (!Array.isArray(bundle.items) || bundle.items.length < 2 || bundle.items.length > 30)
        throw new BusinessError('Isi paket harus 2 sampai 30 baris produk.');
}
function item(bundle, item) {
    const id = Number(item.product_id),
        quantity = Number(item.quantity),
        laserId = Number(item.laser_conversion_id || 0);
    if (
        !Number.isInteger(laserId) ||
        laserId < 0 ||
        (item.size != null && !['number', 'string'].includes(typeof item.size))
    )
        throw new BusinessError('Pilihan isi paket tidak valid.');
    if (
        !Number.isInteger(id) ||
        id < 1 ||
        !Number.isInteger(quantity) ||
        quantity < 1 ||
        quantity > 10000 ||
        id === Number(bundle.product_id)
    )
        throw new BusinessError('Produk isi dan jumlah paket tidak valid.');
    return { id, quantity, laserId };
}
function size(item) {
    const size = String(item.size || '').trim();
    if (Buffer.byteLength(size) > 80) throw new BusinessError('Ukuran terlalu panjang.');
    return size;
}

module.exports = { validate, item, size };
