class ProductVariant {
  constructor(db, schema) { this.db = db; this.schema = schema; }
  async isAvailable() {
    return await this.schema.has('product_variants') && await this.schema.has('product_variant_components')
      && await this.schema.has('order_items', 'product_variant_id', 'product_variant_data');
  }
  async getByProducts(store, ids) {
    if (!ids.length || !await this.isAvailable()) return [];
    const [rows] = await this.db.query(`SELECT v.* FROM product_variants v JOIN products p ON p.product_id=v.product_id AND p.store_id=?
      WHERE v.store_id=? AND v.product_id IN (?) ORDER BY v.id`, [store, store, ids]);
    return rows;
  }
  async getComponentsByProducts(store, ids, masters) {
    const fields = masters ? 'c.id AS recipe_id,c.variant_id,c.component_id,COALESCE(m.name,c.name) AS name,c.quantity' : 'c.id AS recipe_id,c.variant_id,c.name,c.quantity';
    const [rows] = await this.db.query(`SELECT ${fields} FROM product_variant_components c JOIN product_variants v ON v.id=c.variant_id
      ${masters ? 'LEFT JOIN production_components m ON m.id=c.component_id AND m.store_id=?' : ''}
      WHERE v.store_id=? AND v.product_id IN (?) ORDER BY c.id`, masters ? [store, store, ids] : [store, ids]);
    return rows;
  }
}
module.exports = ProductVariant;
