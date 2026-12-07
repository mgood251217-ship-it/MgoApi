const ProductLaserConversionRequest = require('./ProductLaserConversionRequest');
const { number, integer } = require('../utils/orderValues');
const { moneyInputDecimal } = require('../utils/money');
const BusinessError = require('../utils/BusinessError');

function input(data) {
    const productId = integer(data.product_id),
        order = integer(data.order_id),
        quantity = Math.max(1, integer(data.quantity ?? 1));
    let size = String(data.size ?? '-').trim(),
        length = number(data.panjang),
        width = number(data.lebar),
        time = number(data.waktu),
        weight = number(data.kiloan);
    return { productId, order, quantity, size, length, width, time, weight };
}

function discount(data) {
    const value = moneyInputDecimal(data.diskon === '' ? 0 : (data.diskon ?? 0));
    if (value === null)
        throw new BusinessError('Diskon harus berupa angka dengan maksimal 2 angka desimal.');
    return Number(value);
}

function finishing(input) {
    const id = Number(input.finishing_id),
        qty = Number(input.quantity);
    if (
        !Number.isSafeInteger(id) ||
        id < 1 ||
        !Number.isSafeInteger(qty) ||
        qty < 1 ||
        qty > 1000000
    )
        throw new BusinessError('Pilih finishing dan isi jumlah dengan benar.');
    return { id, qty };
}

function finishingDiscount(input) {
    const discount = moneyInputDecimal(input.diskon === '' ? 0 : (input.diskon ?? 0));
    if (discount === null || Number(discount) < 0) throw new BusinessError('Diskon tidak valid.');
    return discount;
}

function bundle(input) {
    if (input.bundle_child) throw new BusinessError('Paket tidak boleh berisi paket lain.');
    if (
        (input.product_variant_id && input.product_variant_id !== '0') ||
        ProductLaserConversionRequest.finishingIds(input.finishing || '').length
    )
        throw new BusinessError(
            'Paket gabungan memakai pilihan isi yang diatur di Center, tanpa finishing tambahan pada produk paket.'
        );
    const quantity = Number(input.quantity ?? 1);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000000)
        throw new BusinessError('Jumlah paket tidak valid.');
    return quantity;
}

function bundleDiscount(input) {
    const discount = Number(input.diskon ?? 0);
    if (!Number.isFinite(discount) || discount < 0 || input.diskon === '')
        throw new BusinessError('Diskon paket tidak valid.');
    return discount;
}

function finishingIds(value) {
    const ids = [
        ...new Set(
            String(value || '')
                .split(',')
                .filter((v) => v.trim() !== '' && Number.isFinite(Number(v)))
                .map(integer)
        ),
    ];
    return ids;
}

function updateId(body) {
    const id = integer(body.order_item_id);
    if (id < 1) throw new BusinessError('Pilih item yang akan diubah.');
    return id;
}
function deleteId(body) {
    const id = integer(body.order_item_id);
    if (id <= 0) throw new BusinessError('ID item tidak valid.');
    return id;
}
module.exports = {
    input,
    discount,
    finishing,
    finishingDiscount,
    bundle,
    bundleDiscount,
    finishingIds,
    updateId,
    deleteId,
};
