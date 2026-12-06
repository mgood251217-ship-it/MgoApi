const ProductFinishingPrice = require('../models/ProductFinishingPrice');
const ProductFinishing = require('../models/ProductFinishing');
const { productUnitType } = require('../utils/productStock');
class ProductFinishingPriceController {
  constructor(db, schema) { this.model = new ProductFinishingPrice(db, schema); this.finishings = new ProductFinishing(db, schema); }
  countsForProducts(store, ids) { return this.model.countsForProducts(store, ids); }
  static requiresDimensions(product) { return ['INDOOR', 'OUTDOOR'].includes(String(product.category || '').trim().toUpperCase()) && productUnitType(product) === 'M2'; }
  static supportsDimensions(product) { return this.requiresDimensions(product) || (String(product.category || '').trim().toUpperCase() === 'LASER A3' && ['PCS', '~'].includes(product.unit_type)); }
  async getByStore(store, category = 0, validOnly = true) {
    const rows = await this.model.getByStore(store, category);
    const allowed = await this.finishings.allowedIdsByProducts(store, rows.map(row => row.product_id));
    for (const row of rows) row.valid = Number(Number(row.valid) === 1 && (allowed[row.product_id] || []).includes(Number(row.finishing_id)));
    return validOnly ? rows.filter(row => row.valid) : rows;
  }
  static calculate(rule, quantity, discount = 0) {
    const unit = Math.max(0, Number(rule.price) - Math.max(0, discount));
    return { unit, amount: unit * quantity, size: Number(rule.panjang) > 0 && Number(rule.lebar) > 0 ? Number(rule.panjang) + 'x' + Number(rule.lebar) : '-' };
  }
}
module.exports = ProductFinishingPriceController;
