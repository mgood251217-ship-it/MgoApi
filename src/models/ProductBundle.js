class ProductBundle {
    constructor(db, schema) {
        this.db = db;
        this.schema = schema;
    }

    async find(store, product) {
        if (!(await this.isAvailable())) return null;
        const [[row]] = await this.db.query(
            'SELECT * FROM product_bundles WHERE store_id=? AND product_id=?',
            [store, product]
        );
        if (!row) return null;
        const [items] = await this.db.query(
            'SELECT * FROM product_bundle_items WHERE bundle_id=? ORDER BY id',
            [row.id]
        );
        return { ...row, items };
    }

    async parentIds(store, ids) {
        if (!ids.length || !(await this.isAvailable())) return [];
        const [rows] = await this.db.query(
            'SELECT product_id FROM product_bundles WHERE store_id=? AND product_id IN (?)',
            [store, ids]
        );
        return rows.map((row) => Number(row.product_id));
    }

    async isAvailable() {
        return (
            (await this.schema.has('product_bundles')) &&
            (await this.schema.has('product_bundle_items')) &&
            (await this.schema.has('product_price_tiers')) &&
            (await this.schema.has('order_items', 'tier_price_data'))
        );
    }

    async countsForProducts(store, ids) {
        return (await this.isAvailable()) ? this.schema.counts('product_bundles', store, ids) : {};
    }

    async getByStore(store) {
        if (!(await this.isAvailable())) return [];
        const [rows] = await this.db.query(
            'SELECT b.*,p.name,p.category_id FROM product_bundles b LEFT JOIN products p ON p.product_id=b.product_id AND p.store_id=? WHERE b.store_id=? ORDER BY b.id',
            [store, store]
        );
        if (!rows.length) return rows;
        const [items] = await this.db.query(
            `SELECT i.*,p.name,c.name AS category FROM product_bundle_items i
      LEFT JOIN products p ON p.product_id=i.product_id AND p.store_id=? LEFT JOIN categories c ON c.category_id=p.category_id AND c.store_id=?
      WHERE i.bundle_id IN (?) ORDER BY i.id`,
            [store, store, rows.map((row) => row.id)]
        );
        for (const row of rows)
            row.items = items.filter((item) => Number(item.bundle_id) === Number(row.id));
        return rows;
    }

    async productsByIds(store, ids) {
        if (!ids.length) return [];
        const [rows] = await this.db.query(
            'SELECT p.*,c.name AS category FROM products p JOIN categories c ON c.category_id=p.category_id AND c.store_id=? WHERE p.store_id=? AND p.product_id IN (?)',
            [store, store, ids]
        );
        return rows;
    }

    async orderItems(store, start, end) {
        const [rows] = await this.db.query(
            "SELECT oi.quantity,oi.tier_price_data FROM order_items oi JOIN orders o ON o.order_id=oi.order_id AND o.store_id=? WHERE oi.store_id=? AND o.date BETWEEN ? AND ? AND JSON_EXTRACT(IF(JSON_VALID(oi.tier_price_data),oi.tier_price_data,'{}'),'$.bundle') IS NOT NULL",
            [store, store, start, end]
        );
        return rows;
    }
}

module.exports = ProductBundle;
