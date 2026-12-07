class Dashboard {
    constructor(db) {
        this.db = db;
    }
    async summary() {
        const [[row]] = await this.db.query(
            'SELECT (SELECT COUNT(*) FROM stores) AS totalCabang,(SELECT COUNT(*) FROM users) AS totalUsers,(SELECT COUNT(*) FROM orders) AS totalOrders,(SELECT COALESCE(SUM(nominal),0) FROM payment) AS totalTransaksi'
        );
        return row;
    }
    async locations() {
        return (await this.db.query('SELECT store_id,name,latitude,longitude FROM locations'))[0];
    }
}
module.exports = Dashboard;
