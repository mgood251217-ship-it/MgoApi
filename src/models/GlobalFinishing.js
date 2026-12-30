const pool = require('../config/db');

const GlobalFinishing = {
    async pricesForFinishings(ids, store) {
        if (!ids.length) return [];
        const [rows] = await pool.query(
            `SELECT f.finishing_id, g.id AS global_finishing_id, g.name AS global_name,
      g.maklun_price AS reasonable_price, g.failed_price FROM finishings f JOIN global_finishings g ON g.id=f.global_finishing_id
      WHERE f.store_id=? AND f.finishing_id IN (?)`,
            [store, ids]
        );
        return rows;
    },
};

module.exports = GlobalFinishing;
