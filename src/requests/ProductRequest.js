const BusinessError = require('../utils/BusinessError');
const { productPriceValues } = require('../utils/productPrices');
const { productStockValue } = require('../utils/productStock');

const integer = (value, fallback = 0) => {
    if (!['number', 'string'].includes(typeof value) || !/^-?\d+$/.test(String(value)))
        return fallback;
    const number = Number(value);
    return Number.isSafeInteger(number) ? number : fallback;
};

const positive = (value) => Math.max(0, integer(value));

function validate(req) {
    const body = req.body || {},
        data = {
            id: body.product_id || 0,
            finishing_id: body.finishing_id || 0,
            store_id: req.user.store_id,
            category_id: body.category_id || 0,
            name: body.name || '',
            price: body.price ?? '',
            unit: body.unit_type || '',
        };
    if (Object.hasOwn(body, 'track_stock')) data.track_stock = body.track_stock;
    if (
        !data.name ||
        !['string', 'number'].includes(typeof data.price) ||
        !String(data.price).trim() ||
        !data.unit
    )
        throw new BusinessError('Validasi gagal: Nama, harga, dan satuan harus diisi.');
    const prices = productPriceValues({ price: data.price });
    if (!prices)
        throw new BusinessError(
            'Harga harus berupa angka positif atau nol, maksimal 13 digit dan 2 angka desimal.'
        );
    data.price = prices[0];
    return data;
}

function search(req) {
    return typeof req.query.search === 'string' ? req.query.search.trim() : '';
}
function pagination(req) {
    return {
        page: Math.max(1, integer(req.query.page, 1)),
        limit: Math.max(1, integer(req.query.limit, 25)),
        category: positive(req.query.category_id),
        search: search(req),
    };
}
function productId(req) {
    const id = req.body.product_id || 0;
    if (!id) throw new BusinessError('ID produk tidak ditemukan.');
    return id;
}
function finishingId(req) {
    const id = positive(req.body.finishing_id);
    if (!id) throw new BusinessError('ID finishing tidak ditemukan.');
    return id;
}
function stock(req, finishing) {
    const id = req.body[finishing ? 'finishing_id' : 'product_id'] || 0,
        quantity = productStockValue(req.body.quantity ?? 0);
    if (quantity === null)
        throw new BusinessError('Stok harus berupa angka, maksimal 11 digit dan 4 angka desimal.');
    if (!id)
        throw new BusinessError(
            finishing ? 'ID finishing tidak ditemukan.' : 'ID produk tidak ditemukan.'
        );
    return { id, quantity };
}

module.exports = { validate, integer, positive, pagination, search, productId, finishingId, stock };
