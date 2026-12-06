const ProductLaserConversion = require('../models/ProductLaserConversion');
const ProductFinishing = require('../models/ProductFinishing');
class ProductLaserConversionController {
  constructor(db, schema) { this.model = new ProductLaserConversion(db, schema); this.finishings = new ProductFinishing(db, schema); }
  static finishingIds(value) { return [...new Set(String(value || '').split(',').map(Number).filter(id => Number.isInteger(id) && id > 0))].sort((a, b) => a - b); }
  static normalizeSize(size) { const text = String(size || '').replace(/[\s\p{Z}]+/gu, ' ').trim(); return text === '-' ? '' : text; }
  static printQuantity(quantity, rule) {
    const total = BigInt(Math.max(0, Math.trunc(Number(quantity)))) * BigInt(rule.print_quantity), denominator = BigInt(rule.product_quantity);
    return Number(total / denominator + (total % denominator ? 1n : 0n));
  }
  countsForProducts(store, ids) { return this.model.countsForProducts(store, ids); }
  async getByStore(store, validOnly = false) {
    const rows = await this.model.getByStore(store);
    if (!rows.length) return rows;
    const allowed = await this.finishings.allowedIdsByProducts(store, rows.map(row => row.product_id));
    const names = new Map((await this.model.getFinishings(store)).map(row => [Number(row.finishing_id), row]));
    const legacy = !await this.model.hasVariants();
    for (const row of rows) {
      row.legacy_fallback = legacy;
      row.finishing_names = ProductLaserConversionController.finishingIds(row.finishing_ids).map(id => {
        if (!names.has(id) || !(allowed[row.product_id] || []).includes(id)) row.valid = 0;
        return names.get(id)?.name || `Finishing tidak tersedia (#${id})`;
      }).join(', ');
    }
    return validOnly ? rows.filter(row => Number(row.valid) === 1) : rows;
  }
}
module.exports = ProductLaserConversionController;
