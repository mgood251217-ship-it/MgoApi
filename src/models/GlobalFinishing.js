const db = require('../config/db');
const Schema = require('./Schema');

const schemas = new WeakMap();

const GlobalFinishing = {
    schemaFor(connection) {
        if (!schemas.has(connection)) schemas.set(connection, new Schema(connection));
        return schemas.get(connection);
    },

    async pricesForFinishings(
        ids,
        store,
        connection = db,
        schema = GlobalFinishing.schemaFor(connection)
    ) {
        if (
            !ids.length ||
            !(await schema.has('global_finishings')) ||
            !(await schema.has('finishings', 'global_finishing_id'))
        )
            return [];
        const [rows] = await connection.query(
            `SELECT f.finishing_id, g.id AS global_finishing_id, g.name AS global_name,
      g.maklun_price AS reasonable_price, g.failed_price FROM finishings f JOIN global_finishings g ON g.id=f.global_finishing_id
      WHERE f.store_id=? AND f.finishing_id IN (?)`,
            [store, ids]
        );
        return rows;
    },
};

module.exports = GlobalFinishing;