const scalar = (value) => ['string', 'number'].includes(typeof value);

function productStockValue(value) {
    if (!scalar(value)) return null;
    const text = String(value).trim() || '0';
    return /^-?[0-9]{1,11}(?:\.[0-9]{1,4})?$/.test(text) ? text : null;
}

function productUnitType(product) {
    const unit = String(product.unit_type || '')
        .trim()
        .toUpperCase();
    return { M: 'M2', CM: 'CM2' }[unit] || unit;
}

const tracksStock = (row) =>
    row.track_stock != null ? Number(row.track_stock) === 1 : row.unit_type !== '~';

const finishingUsesLegacyLength = (finishing, size) =>
    ['M', 'CM'].includes(finishing.unit_type) &&
    /^\d+(?:\.\d+)?(?:\s*(?:M|CM))?$/i.test(String(size).trim());

async function saveStockTracking(db, schema, table, id, input) {
    if (!['products', 'finishings'].includes(table)) throw Error('Tabel stok tidak valid.');
    if (!(await schema.has(table, 'track_stock'))) return;
    const key = table === 'products' ? 'product_id' : 'finishing_id';
    const [[row]] = await db.query(`SELECT unit_type, track_stock FROM ${table} WHERE ${key}=?`, [
        id,
    ]);
    if (!row) return;
    const tracked =
        row.unit_type === '~'
            ? 0
            : Object.hasOwn(input, 'track_stock')
              ? Number(String(input.track_stock) === '1')
              : Number(tracksStock(row));
    await db.query(
        `UPDATE ${table} SET track_stock=?, unit_type=IF(unit_type='~','PCS',unit_type) WHERE ${key}=?`,
        [tracked, id]
    );
}

module.exports = {
    productStockValue,
    productUnitType,
    tracksStock,
    finishingUsesLegacyLength,
    saveStockTracking,
};
