const ProductPriceTier = require('../models/ProductPriceTier');
const { productUnitType } = require('../utils/productStock');
class ProductPriceTierController {
  constructor(db, schema) { this.model = new ProductPriceTier(db, schema); }
  rulesForProducts(store, ids) { return this.model.rulesForProducts(store, ids); }
  rulesForVariants(store, product) { return this.model.rulesForVariants(store, product); }
  static isWeightMaterial(product) { const unit = productUnitType(product); return unit === 'KG' || (unit === 'PCS' && String(product.name || product.product_name || product.judul || '').toUpperCase().includes('BAHAN')); }
  static usesTime(product) { return productUnitType(product) === 'MENIT' || (['PCS', '~'].includes(productUnitType(product)) && String(product.category || '').trim().toUpperCase() === 'JASA' && ['SETTING', 'POTONG AKRILIK'].includes(String(product.name || '').trim().toUpperCase())); }
  static measure(product) { const unit = productUnitType(product); if (this.usesTime(product)) return null; if (['PCS', '~'].includes(unit)) return 'pcs'; if (unit === 'CM2') return 'cm2'; if (unit === 'M2' && !['DTF', 'DTF UV'].includes(String(product.category || '').trim().toUpperCase())) return 'm2'; return null; }
  static choose(rules, quantity) { return rules.reduce((selected, rule) => Number(Number(quantity).toFixed(8)) > Number(rule.quantity_above) && (!selected || Number(rule.quantity_above) > Number(selected.quantity_above)) ? rule : selected, null); }
}
module.exports = ProductPriceTierController;
