class ProductFinishingPrice {
    constructor(db, schema) {
        this.db = db;
        this.schema = schema;
    }

    async table() {
        if (!(await this.schema.has('order_items', 'product_finishing_price_id'))) return null;
        for (const name of ['product_package', 'product_finishing_prices'])
            if (
                await this.schema.has(
                    name,
                    'id',
                    'store_id',
                    'product_id',
                    'finishing_id',
                    'panjang',
                    'lebar',
                    'price'
                )
            )
                return name;
        return null;
    }

    async countsForProducts(store, ids) {
        const table = await this.table();
        return table ? this.schema.counts(table, store, ids) : {};
    }

    async getByStore(store, category = 0) {
        const table = await this.table();
        if (!table) return [];
        const tracking = (await this.schema.has('finishings', 'track_stock'))
            ? 'f.track_stock=1'
            : "f.unit_type<>'~'";
        const [rows] = await this.db.query(
            `SELECT r.*,p.name AS product_name,p.category_id,c.name AS category,f.name AS finishing_name,
      f.unit_type AS finishing_unit_type,(${tracking}) AS finishing_track_stock,
      (c.name IN ('INDOOR','OUTDOOR') AND p.unit_type IN ('M','M2')) AS uses_area,
      ((c.name IN ('INDOOR','OUTDOOR') AND p.unit_type IN ('M','M2')) OR (c.name='LASER A3' AND r.panjang>0 AND r.lebar>0)) AS requires_size,
      (p.product_id IS NOT NULL AND c.category_id IS NOT NULL AND f.finishing_id IS NOT NULL AND (
        (c.name IN ('INDOOR','OUTDOOR') AND p.unit_type IN ('M','M2') AND r.panjang>0 AND r.lebar>0)
        OR (c.name='LASER' AND p.unit_type IN ('PCS','~') AND r.panjang=0 AND r.lebar=0)
        OR (c.name='LASER A3' AND p.unit_type IN ('PCS','~') AND ((r.panjang=0 AND r.lebar=0) OR (r.panjang>0 AND r.lebar>0))))) AS valid
      FROM ${table} r LEFT JOIN products p ON p.product_id=r.product_id AND p.store_id=?
      LEFT JOIN categories c ON c.category_id=p.category_id AND c.store_id=? LEFT JOIN finishings f ON f.finishing_id=r.finishing_id AND f.store_id=?
      WHERE r.store_id=? AND (?=0 OR p.category_id=?) ORDER BY c.name,p.name,r.panjang,r.lebar`,
            [store, store, store, store, category, category]
        );
        return rows;
    }
}

module.exports = ProductFinishingPrice;
