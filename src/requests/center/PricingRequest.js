const Input = require('./CatalogRequest');
const BusinessError = require('../../utils/BusinessError');
function command(input) {
    const value = Input.text(input.command);
    if (!['save', 'delete'].includes(value)) throw new BusinessError('Pilih aksi yang valid.');
    return value;
}
function tiers(input, measure) {
    const quantities = input.quantity_above ?? [],
        prices = input.price ?? [];
    if (
        !Array.isArray(quantities) ||
        !Array.isArray(prices) ||
        quantities.length !== prices.length ||
        prices.length > 500
    )
        throw new BusinessError('Daftar tingkatan tidak valid.');
    const seen = new Set();
    return quantities.map((value, i) => {
        const above = Input.decimal(value, 4, 999999999999.9999),
            key = Number(above).toFixed(4);
        if (measure === 'pcs' && !Number.isInteger(Number(above)))
            throw new BusinessError('Batas PCS harus bilangan bulat.');
        if (seen.has(key))
            throw new BusinessError('Batas jumlah yang sama tidak boleh ditulis dua kali.');
        seen.add(key);
        return {
            quantity_above: above,
            price: Input.decimal(prices[i], 2, 9999999999999.99, true),
        };
    });
}
module.exports = { ...Input, command, tiers };
