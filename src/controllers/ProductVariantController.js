const ProductVariant = require('../models/ProductVariant');
const ProductionComponent = require('../models/ProductionComponent');
class ProductVariantController {
  constructor(db, schema) { this.model = new ProductVariant(db, schema); this.components = new ProductionComponent(db, schema); }
  isAvailable() { return this.model.isAvailable(); }
  async getByProducts(store, ids) {
    ids = [...new Set(ids.map(Number))];
    if (!ids.length || !await this.isAvailable()) return {};
    const rows = await this.model.getByProducts(store, ids);
    const masters = await this.components.isAvailable();
    const names = new Map(masters ? (await this.components.getByStore(store)).map(row => [Number(row.id), row.name]) : []);
    const byVariant = {};
    for (const row of await this.model.getComponentsByProducts(store, ids, masters)) {
      const component = { name: names.get(Number(row.component_id)) ?? row.name, quantity: Number(row.quantity), recipe_id: Number(row.recipe_id) };
      if (Number(row.component_id)) component.component_id = Number(row.component_id);
      (byVariant[row.variant_id] ||= []).push(component);
    }
    const result = {};
    for (const row of rows) {
      row.options = typeof row.options_json === 'string' ? JSON.parse(row.options_json) : row.options_json;
      row.label = Object.values(row.options).join(' / '); row.components = byVariant[row.id] || [];
      delete row.options_json; delete row.combination_key;
      (result[row.product_id] ||= []).push(row);
    }
    return result;
  }
  async getByProduct(store, product) { return (await this.getByProducts(store, [product]))[product] || []; }
}
module.exports = ProductVariantController;
