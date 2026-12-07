class ProductPriceTier {
    constructor(db, schema) {
        this.db = db;
        this.schema = schema;
    }

    async rules(store, product, variant = 0) {
        if (!(await this.isAvailable())) return [];
        if (variant)
            return (await this.rulesForVariants(store, product))
                .filter((row) => Number(row.product_variant_id) === Number(variant))
                .map(({ product_variant_id, ...row }) => row);
        return (await this.rulesForProducts(store, [product])).map(({ product_id, ...row }) => row);
    }

    async getItems(store, order, product = 0) {
        if (!(await this.isAvailable())) return [];
        const [rows] = await this.db.query(
            'SELECT * FROM order_items WHERE store_id=? AND order_id=? AND (?=0 OR product_id=?) AND tier_price_data IS NOT NULL ORDER BY order_item_id',
            [store, order, product, product]
        );
        return rows;
    }

    async getProduct(store, id) {
        const [[row]] = await this.db.query(
            'SELECT p.*,c.name AS category FROM products p LEFT JOIN categories c ON c.category_id=p.category_id WHERE p.product_id=? AND p.store_id=?',
            [id, store]
        );
        return row || null;
    }

    async getFinishing(store, id) {
        const [[row]] = await this.db.query(
            'SELECT * FROM finishings WHERE finishing_id=? AND store_id=?',
            [id, store]
        );
        return row || null;
    }

    async saveItem(store, order, id, item, update) {
        const fields = [
            'product_id',
            'judul',
            'size',
            'quantity',
            'unit',
            'amount',
            'finishing',
            'tier_price_data',
        ];
        const values = [
            item.product_id,
            item.judul,
            item.size,
            item.quantity,
            item.unit,
            item.amount,
            item.finishing_str,
            item.tier_price_data ?? null,
        ];
        if (await new (require('./ProductVariant'))(this.db, this.schema).isAvailable()) {
            fields.push('product_variant_id', 'product_variant_data');
            values.push(item.product_variant_id ?? null, item.product_variant_data ?? null);
        }
        if (await new (require('./ProductFinishingPrice'))(this.db, this.schema).table()) {
            fields.push('product_finishing_price_id');
            values.push(item.product_finishing_price_id ?? null);
        }
        if (await this.schema.has('order_items', 'laser_product_id')) {
            fields.push('laser_product_id');
            values.push(item.laser_product_id ?? null);
        }
        if (update)
            await this.db.query(
                `UPDATE order_items SET ${fields.map((field) => field + '=?').join(',')} WHERE order_item_id=? AND store_id=?`,
                [...values, id, store]
            );
        else
            await this.db.query(
                `INSERT INTO order_items (${fields.join(',')},store_id,order_id) VALUES (${fields.map(() => '?').join(',')},?,?)`,
                [...values, store, order]
            );
    }

    async isAvailable() {
        return (
            (await this.schema.has('product_price_tiers')) &&
            (await this.schema.has('order_items', 'tier_price_data'))
        );
    }

    async rulesForProducts(store, ids) {
        if (!ids.length || !(await this.isAvailable())) return [];
        const [rows] = await this.db.query(
            'SELECT product_id,quantity_above,price FROM product_price_tiers WHERE store_id=? AND product_id IN (?) ORDER BY product_id,quantity_above',
            [store, ids]
        );
        return rows;
    }

    async rulesForVariants(store, product) {
        const ProductVariant = require('./ProductVariant');
        if (
            !(await this.isAvailable()) ||
            !(await this.schema.has('product_variant_price_tiers')) ||
            !(await new ProductVariant(this.db, this.schema).isAvailable())
        )
            return [];
        const [rows] = await this.db.query(
            'SELECT product_variant_id,quantity_above,price FROM product_variant_price_tiers WHERE store_id=? AND product_id=? ORDER BY product_variant_id,quantity_above',
            [store, product]
        );
        return rows;
    }
}

module.exports = ProductPriceTier;
