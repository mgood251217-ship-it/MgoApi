class ProductionComponent {
  constructor(db, schema) { this.db = db; this.schema = schema; }
  async isAvailable() { return await this.schema.has('production_components') && await this.schema.has('product_variant_components', 'component_id'); }
  async getByStore(store) { const [rows] = await this.db.query('SELECT id,name FROM production_components WHERE store_id=?', [store]); return rows; }
}
module.exports = ProductionComponent;
