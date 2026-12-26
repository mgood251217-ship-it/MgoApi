const db = require('../config/db');
const Schema = require('./Schema');

const schemas = new WeakMap();

const ProductionComponent = {
    schemaFor(connection) {
        if (!schemas.has(connection)) schemas.set(connection, new Schema(connection));
        return schemas.get(connection);
    },

    async isAvailable(connection = db, schema = ProductionComponent.schemaFor(connection)) {
        return (
            (await schema.has('production_components')) &&
            (await schema.has('product_variant_components', 'component_id'))
        );
    },

    async getByStore(store, connection = db, schema = ProductionComponent.schemaFor(connection)) {
        if (!(await ProductionComponent.isAvailable(connection, schema))) return [];
        const [rows] = await connection.query(
            'SELECT id,name FROM production_components WHERE store_id=? ORDER BY name,id',
            [store]
        );
        return rows;
    },
};

module.exports = ProductionComponent;