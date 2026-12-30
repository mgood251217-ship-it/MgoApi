const pool = require('../config/db');

const ProductionComponent = {
    async isAvailable() {
        return true;
    },

    async getByStore(store) {
        const [rows] = await pool.query(
            'SELECT id,name FROM production_components WHERE store_id=? ORDER BY name,id',
            [store]
        );
        return rows;
    },
};

module.exports = ProductionComponent;
