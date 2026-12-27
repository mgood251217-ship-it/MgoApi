const CatalogContext = require('./CatalogContext');
const Input = CatalogContext.Input;
const FinishingMigration = require('../../models/center/FinishingMigration');
const Finishing = require('../../models/ProductFinishing');
const { finishingIds } = require('../ProductLaserConversionController');
const { snapshotReferences } = require('../FinishingMigrationController');
const { productUnitType } = require('../../utils/productStock');
const BusinessError = require('../../utils/BusinessError');
const refs = [
    ['product_package', 'finishing_id', null],
    ['product_finishing_prices', 'finishing_id', null],
    ['product_laser_conversion', 'finishing_ids', null],
    ['order_items', 'finishing', 'tier_price_data'],
    ['deleted_order_items', 'finishing', 'tier_price_data'],
    ['failure', 'finishing', 'tier_price_data'],
];
function replaceIds(value, source, target) {
    const ids = finishingIds(value);
    if (!ids.includes(source)) return value;
    return [...new Set(ids.map((id) => (id === source ? target : id)))]
        .sort((a, b) => a - b)
        .join(',');
}

function action(deleting) {
    return CatalogContext.write(
        [
            'products',
            'finishings',
            'product_finishings',
            'orders',
            'product_finishing_prices',
            'product_laser_conversion',
            'product_bundles',
            'failures',
        ],
        async ({ db, schema, model, store, input, req }) => {
            const source = Input.id(deleting ? req.params.id : input.source_finishing_id),
                target = deleting ? 0 : Input.id(input.target_finishing_id),
                migration = FinishingMigration,
                counts = {};
            const old = await model.find('finishings', store, source, true);
            if (!deleting) {
                const next = await model.find('finishings', store, target, true);
                if (source === target || productUnitType(old) !== productUnitType(next))
                    throw new BusinessError('Pilih finishing berbeda dengan satuan yang sama.');
            }
            for (const [table, csv, snapshot] of refs)
                for (const row of await migration.rows(
                    table,
                    store,
                    source,
                    csv,
                    snapshot,
                    schema
                )) {
                    const data =
                        snapshot && row[snapshot]
                            ? typeof row[snapshot] === 'string'
                                ? JSON.parse(row[snapshot])
                                : row[snapshot]
                            : null;
                    const ids = finishingIds(row[csv]),
                        direct = ids.includes(source),
                        referenced = data && snapshotReferences(data, source);
                    if (!direct && !referenced) continue;
                    if (deleting)
                        throw new BusinessError(
                            'Finishing masih dipakai di ' +
                                table +
                                '. Migrasikan referensinya terlebih dahulu.'
                        );
                    if (
                        table === 'order_items' &&
                        ids.includes(target) &&
                        !(data?.stock?.finishings?.[source] != null)
                    )
                        throw new BusinessError(
                            'Item memakai finishing asal dan tujuan tanpa snapshot stok. Periksa sebelum migrasi.'
                        );
                    const changes = {};
                    if (direct) changes[csv] = replaceIds(row[csv], source, target);
                    if (data) {
                        const before = JSON.stringify(data);
                        replace(data, source, target);
                        if (JSON.stringify(data) !== before)
                            changes[snapshot] = JSON.stringify(data);
                    }
                    if (Object.keys(changes).length) {
                        await migration.updateRow(table, row, changes, schema);
                        counts[table] = (counts[table] || 0) + 1;
                    }
                }
            for (const product of await migration.linkedProducts(store, source, schema)) {
                const ids = Finishing.ids(product.finishing_ids).flatMap((id) =>
                    id === source ? (deleting ? [] : [target]) : [id]
                );
                await model.productFinishings(
                    product.product_id,
                    [...new Set(ids)].sort((a, b) => a - b)
                );
            }
            if (deleting) await model.remove('finishings', store, source);
            return { counts };
        }
    );
}
const FinishingMigrationController = {
    async migrate(req, res, next) {
        return action(false)(req, res, next);
    },
    async delete(req, res, next) {
        return action(true)(req, res, next);
    },
    replace(node, source, target, parent = '') {
        if (!node || typeof node !== 'object') return;
        for (const [key, value] of Object.entries(node)) {
            if (
                parent === 'stock' &&
                key === 'finishings' &&
                value &&
                Object.hasOwn(value, String(source))
            ) {
                value[target] = Number(value[target] || 0) + Number(value[source]);
                delete value[source];
            } else if (
                ((parent === 'standalone_finishing' && key === 'id') || key === 'finishing_id') &&
                Number(value) === source
            )
                node[key] = target;
            else if (
                ['finishing', 'finishing_ids', 'finishing_str'].includes(key) &&
                ['string', 'number'].includes(typeof value)
            )
                node[key] = replaceIds(value, source, target);
            else FinishingMigrationController.replace(value, source, target, key);
        }
    },
};

module.exports = FinishingMigrationController;
