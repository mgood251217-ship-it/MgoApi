const Input = require('./CatalogRequest');
const BusinessError = require('../../utils/BusinessError');
const fold = (value) => Input.text(value).replace(/\s+/gu, ' ').toUpperCase();
const unit = (value) => ({ M2: 'M', CM2: 'CM', '~': 'PCS' })[fold(value)] || fold(value);
const json = (value) => JSON.stringify(value).replace(/\//g, '\\/');
function parseOptions(value) {
    let options = value;
    if (typeof value === 'string') {
        try {
            options = JSON.parse(value);
        } catch (error) {
            if (error instanceof SyntaxError)
                throw new BusinessError('Pilihan varian tidak valid.');
            throw error;
        }
    }
    if (!options || Array.isArray(options) || typeof options !== 'object')
        throw new BusinessError('Pilihan varian tidak valid.');
    return options;
}
function variantKey(value) {
    const options = parseOptions(value);
    if (
        !options ||
        Array.isArray(options) ||
        typeof options !== 'object' ||
        !Object.keys(options).length
    )
        throw new BusinessError('Pilihan varian tidak valid.');
    return json(
        Object.fromEntries(
            Object.entries(options)
                .map(([key, value]) => [
                    fold(key),
                    fold(
                        ['string', 'number', 'boolean'].includes(typeof value)
                            ? String(value)
                            : value
                    ),
                ])
                .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        )
    );
}
function map(value = {}) {
    if (!value || typeof value !== 'object' || Object.keys(value).length > 1000)
        throw new BusinessError('Daftar pilihan tidak valid.');
    return value;
}
function price(value, inherit = false) {
    return inherit && value === '' ? null : Input.decimal(value);
}
function master(input, old = {}, finishing = false) {
    const name = fold(input.name),
        category = fold(input.category ?? ''),
        type = unit(input.unit_type);
    if (
        !name ||
        Buffer.byteLength(name) > 255 ||
        Buffer.byteLength(category) > 255 ||
        !(finishing ? ['PCS', 'M', 'CM'].includes(type) : /^[A-Z0-9]{1,10}$/.test(type))
    )
        throw new BusinessError('Isi nama, kategori dan satuan yang valid.');
    const scope = input.save_scope ?? 'global';
    if (!['global', 'linked'].includes(scope))
        throw new BusinessError('Pilihan penerapan tidak valid.');
    const fields = scope === 'linked' ? (input.linked_fields ?? []) : [];
    if (
        !Array.isArray(fields) ||
        fields.some((f) => !['name', 'category', 'unit_type', 'price', 'track_stock'].includes(f))
    )
        throw new BusinessError('Pilihan kolom tidak valid.');
    if (scope === 'linked' && (!old.id || !fields.length))
        throw new BusinessError('Pilih minimal satu kolom untuk data terhubung.');
    if (fields.includes('unit_type') && !['PCS', 'M', 'CM', 'KG', 'MENIT'].includes(type))
        throw new BusinessError('Satuan produk tidak valid.');
    let track = old.track_stock ?? null;
    if (Object.hasOwn(input, 'track_stock')) {
        if (!['0', '1'].includes(String(input.track_stock)))
            throw new BusinessError('Kelola stok tidak valid.');
        track = Number(input.track_stock);
    }
    if (finishing && track === null) throw new BusinessError('Pilih kelola stok.');
    return {
        name,
        category,
        unit_type: type,
        ...(track !== null ? { track_stock: track } : {}),
        maklun_price: price(
            finishing ? (old.maklun_price ?? 0) : (input.maklun_price ?? old.maklun_price ?? 0)
        ),
        ...(finishing ? { failed_price: price(old.failed_price ?? 0) } : {}),
        scope,
        fields,
    };
}
module.exports = { ...Input, fold, unit, json, parseOptions, variantKey, map, price, master };
