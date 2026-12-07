const Input = require('./CatalogRequest');
const Stock = require('../GlobalStockRequest');
const { dateTime } = require('../../utils/orderValues');
const BusinessError = require('../../utils/BusinessError');
function field(value, required = true, max = 255) {
    const text = Input.text(value);
    if ((required && !text) || Buffer.byteLength(text) > max)
        throw new BusinessError('Nama, varian, atau satuan tidak valid.');
    return text;
}
const units = {
    ROLL: 'ROLL',
    PCS: 'PCS',
    LEMBAR: 'LEMBAR',
    RIM: 'RIM',
    SET: 'SET',
    PAK: 'PAK',
    PACK: 'PAK',
    BOX: 'BOX',
    BOTOL: 'BOTOL',
    KG: 'KG',
    GRAM: 'GRAM',
    LITER: 'LITER',
    LITRE: 'LITER',
    ML: 'ML',
    METER: 'M',
};
function metadata(input) {
    const legacy = !Object.hasOwn(input, 'variant') && !Object.hasOwn(input, 'unit_type');
    let variant,
        unit,
        explicit = true;
    if (legacy) {
        const size = field(input.size, false),
            known = units[size.toUpperCase()];
        variant = known ? '' : size;
        unit = known || 'PCS';
        explicit = !!known;
    } else {
        variant = field(input.variant ?? '', false);
        unit = field(input.unit_type, true, 32).toUpperCase();
    }
    if (variant === '-') variant = '';
    return { variant, unit_type: unit, explicit_unit: explicit };
}
function interval(query) {
    for (const key of ['start_date', 'end_date'])
        if (query[key] != null && typeof query[key] !== 'string')
            throw new BusinessError('Tanggal tidak valid.');
    const result = Input.interval(query);
    if (result.start > result.end)
        throw new BusinessError('Tanggal awal tidak boleh melewati tanggal akhir.');
    return result;
}
function month(query) {
    return Stock.month({ query });
}
function migration(input) {
    const target = Input.id(input.target_id),
        raw = input.source_ids;
    if (!Array.isArray(raw) || !raw.length || raw.length > 200)
        throw new BusinessError('Pilih 1 sampai 200 barang sumber.');
    const sources = raw.map((id) => Input.id(id));
    if (new Set(sources).size !== sources.length || sources.includes(target))
        throw new BusinessError('Barang sumber berulang atau sama dengan tujuan.');
    if (input.source_count != null && Input.id(input.source_count) !== sources.length)
        throw new BusinessError('Pilihan barang tidak lengkap.');
    return { target, sources };
}
module.exports = {
    ...Input,
    field,
    metadata,
    interval,
    month,
    migration,
    today: () => dateTime().slice(0, 10),
};
