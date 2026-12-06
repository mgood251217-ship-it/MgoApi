const ProductFinishing = require('../models/ProductFinishing');
class ProductFinishingController {
  constructor(db, schema) { this.model = new ProductFinishing(db, schema); }
  async getByProduct(store, product, item = 0) {
    const rows = await this.model.getByProduct(store, product);
    const previous = await this.model.previousIds(store, product, item);
    return rows.concat(await this.model.finishingsByIds(store, previous.filter(id => !rows.some(row => Number(row.finishing_id) === id))));
  }
}
module.exports = ProductFinishingController;
