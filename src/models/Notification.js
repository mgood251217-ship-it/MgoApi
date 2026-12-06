const {
  dateTime
} = require('../utils/orderValues');
class Notification {
  constructor(db, schema) {
    this.db = db;
    this.schema = schema;
  }
  async isAvailable() {
    return (await this.schema.has('notification_types')) && (await this.schema.has('store_notifications'));
  }
  async getType(code) {
    const [[row]] = await this.db.query('SELECT id FROM notification_types WHERE code=?', [code]);
    return row || null;
  }
  async create(code, store, source, order, item, data = null) {
    const type = await this.getType(code);
    if (!type) throw Error('Jenis notifikasi belum tersedia. Jalankan notifications.sql.');
    const [row] = await this.db.query('INSERT INTO store_notifications (notification_type_id,store_id,source_store_id,order_id,order_item_id,data,created_at) VALUES (?,?,?,?,?,?,?)', [type.id, store, source, order, item, data ? JSON.stringify(data) : null, dateTime()]);
    return row.insertId;
  }
}
module.exports = Notification;
