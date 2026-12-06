class ProductPriceTier {
  constructor(db, schema) { this.db = db; this.schema = schema; }
  async isAvailable() { return await this.schema.has('product_price_tiers') && await this.schema.has('order_items', 'tier_price_data'); }
  async rulesForProducts(store, ids) {
    if (!ids.length || !await this.isAvailable()) return [];
    const [rows] = await this.db.query('SELECT product_id,quantity_above,price FROM product_price_tiers WHERE store_id=? AND product_id IN (?) ORDER BY product_id,quantity_above', [store, ids]);
    return rows;
  }
  async rulesForVariants(store, product) {
    const ProductVariant = require('./ProductVariant');
    if (!await this.isAvailable() || !await this.schema.has('product_variant_price_tiers') || !await new ProductVariant(this.db, this.schema).isAvailable()) return [];
    const [rows] = await this.db.query('SELECT product_variant_id,quantity_above,price FROM product_variant_price_tiers WHERE store_id=? AND product_id=? ORDER BY product_variant_id,quantity_above', [store, product]);
    return rows;
  }
}
module.exports = ProductPriceTier;
