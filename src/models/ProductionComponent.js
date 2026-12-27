const pool = require('../config/db');
const Schema = require('./Schema');

const schemas = new WeakMap();

const ProductionComponent = {
    schemaFor() {
        if (!schemas.has(pool)) schemas.set(pool, Schema);
        return schemas.get(pool);
    },

    async isAvailable(schema = ProductionComponent.schemaFor()) {
        return (
            (await schema.has('production_components')) &&
            (await schema.has('product_variant_components', 'component_id'))
        );
    },

    async getByStore(store, schema = ProductionComponent.schemaFor()) {
        if (!(await ProductionComponent.isAvailable(schema))) return [];
        const [rows] = await pool.query(
            'SELECT id,name FROM production_components WHERE store_id=? ORDER BY name,id',
            [store]
        );
        return rows;
    },
};

module.exports = ProductionComponent;
