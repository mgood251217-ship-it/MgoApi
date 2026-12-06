const Notification = require('../models/Notification');
class NotificationController {
  constructor(db, schema) {
    this.model = new Notification(db, schema);
  }
  async maklunReceived(source, destination, order, item, previous) {
    if (!destination || destination === source || destination === previous || !(await this.model.isAvailable())) return false;
    await this.model.create('MAKLUN_IN', destination, source, order, item);
    return true;
  }
  processLabel(value) {
    const text = String(value || '').trim();
    return {
      BELUM: 'Belum diproses',
      DIPROSES: 'Diproses',
      SELESAI: 'Selesai'
    }[text.toUpperCase()] || text;
  }
  async maklunProcessUpdated(source, destination, order, item, before, after) {
    const process = this.processLabel(after),
      previous = this.processLabel(before);
    if (source === destination || previous.replace(/\s+/gu, ' ').toLowerCase() === process.replace(/\s+/gu, ' ').toLowerCase()) return false;
    if (!(await this.model.isAvailable()) || !(await this.model.getType('MAKLUN_PROCESS'))) return false;
    await this.model.create('MAKLUN_PROCESS', source, destination, order, item, {
      process
    });
    return true;
  }
}
module.exports = NotificationController;
