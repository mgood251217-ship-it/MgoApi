const pool = require('../config/db');
const Schema = require('../models/Schema');
const FinishingMigration = require('../models/FinishingMigration');
const ProductFinishing = require('../models/ProductFinishing');
const { finishingIds } = require('./ProductLaserConversionController');
const BusinessError = require('../utils/BusinessError');

const references = [
    ['product_package', 'finishing_id', null, 'harga paket'],
    ['product_finishing_prices', 'finishing_id', null, 'harga paket lama'],
    ['product_laser_conversion', 'finishing_ids', null, 'konversi print laser'],
    ['order_items', 'finishing', 'tier_price_data', 'item order'],
    ['deleted_order_items', 'finishing', 'tier_price_data', 'item arsip order'],
    ['failure', 'finishing', 'tier_price_data', 'kegagalan'],
];

const FinishingMigrationController = {
    async delete(store, source) {
        const db = await pool.getConnection(),
            schema = Schema,
            model = FinishingMigration;
        try {
            await db.beginTransaction();
            await db.query('SELECT administrator FROM stores WHERE store_id=? FOR UPDATE', [store]);
            const [[finishing]] = await db.query(
                'SELECT * FROM finishings WHERE store_id=? AND finishing_id=? FOR UPDATE',
                [store, source]
            );
            if (!finishing) throw new BusinessError('Finishing tidak ditemukan.');
            const usage = [];
            for (const [table, csv, snapshot, label] of references) {
                let count = 0;
                for (const row of await model.rows(table, store, source, csv, snapshot, schema)) {
                    const direct = finishingIds(row[csv]).includes(source);
                    let referenced = false;
                    if (snapshot && row[snapshot]) {
                        try {
                            referenced = snapshotReferences(
                                typeof row[snapshot] === 'string'
                                    ? JSON.parse(row[snapshot])
                                    : row[snapshot],
                                source
                            );
                        } catch {
                            throw new BusinessError(
                                'Snapshot baris #' +
                                    (row.order_item_id ?? row.failure_id ?? row.id ?? '-') +
                                    ' tidak valid. Periksa datanya sebelum migrasi.'
                            );
                        }
                    }
                    if (direct || referenced) count++;
                }
                if (count) usage.push(`${label} (${count} baris)`);
            }
            if (usage.length)
                throw new BusinessError(
                    'Finishing belum bisa dihapus: masih dipakai di ' +
                        usage.join(', ') +
                        '. Migrasikan referensinya ke finishing pengganti sebelum dihapus. Jumlah Item Order hanya menghitung order aktif.'
                );
            for (const product of await model.linkedProducts(store, source, schema)) {
                const ids = ProductFinishing.ids(product.finishing_ids).filter(
                    (id) => id !== source
                );
                await db.query(
                    'UPDATE products SET finishing_ids=? WHERE store_id=? AND product_id=?',
                    [JSON.stringify(ids), store, product.product_id]
                );
            }
            await db.query('DELETE FROM finishings WHERE store_id=? AND finishing_id=?', [
                store,
                source,
            ]);
            await db.commit();
        } catch (e) {
            await db.rollback();
            throw e;
        } finally {
            db.release();
        }
    },
    snapshotReferences(node, source, parent = '') {
        if (!node || typeof node !== 'object') return false;
        return Object.entries(node).some(([key, value]) => {
            if (
                parent === 'stock' &&
                key === 'finishings' &&
                value &&
                typeof value === 'object' &&
                Object.hasOwn(value, String(source))
            )
                return true;
            if ((parent === 'standalone_finishing' && key === 'id') || key === 'finishing_id')
                return Number(value) === source;
            if (
                ['finishing', 'finishing_ids', 'finishing_str'].includes(key) &&
                ['number', 'string'].includes(typeof value)
            )
                return finishingIds(value).includes(source);
            return FinishingMigrationController.snapshotReferences(value, source, key);
        });
    },
};

module.exports = FinishingMigrationController;
