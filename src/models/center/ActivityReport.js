const db = require('../../config/db');
const Schema = require('../Schema');
const Variant = require('../ProductVariant');

const schemas = new WeakMap();

const ActivityReport = {
    schemaFor(connection) {
        if (!schemas.has(connection)) schemas.set(connection, new Schema(connection));
        return schemas.get(connection);
    },

    async stores(connection = db) {
        return (
            await connection.query(
                'SELECT store_id,name,branch FROM stores ORDER BY name,branch,store_id'
            )
        )[0];
    },

    async events(store, from, until, page, connection = db) {
        const params = [store, from, until],
            a = ' FROM activity r WHERE r.store_id=? AND r.date>=? AND r.date<?',
            d = ' FROM deleted_orders r WHERE r.store_id=? AND r.deleted_at>=? AND r.deleted_at<?';
        const total =
                Number((await connection.query('SELECT COUNT(*) n' + a, params))[0][0].n) +
                Number((await connection.query('SELECT COUNT(*) n' + d, params))[0][0].n),
            totalPages = Math.max(1, Math.ceil(total / 50));
        page = Math.min(page, totalPages);
        const rows = (
            await connection.query(
                "SELECT 'activity' AS type,r.activity_id AS id,r.date AS event_date" +
                    a +
                    " UNION ALL SELECT 'archive' AS type,r.order_id AS id,r.deleted_at AS event_date" +
                    d +
                    ' ORDER BY event_date DESC,type,id DESC LIMIT 50 OFFSET ?',
                [...params, ...params, (page - 1) * 50]
            )
        )[0];
        return { total, totalPages, page, events: rows };
    },

    async activities(store, ids, connection = db, schema = ActivityReport.schemaFor(connection)) {
        if (!ids.length) return [];
        const modern =
            (await schema.has('activity_types')) &&
            (await schema.has('activity', 'activity_type_id', 'data'));
        return (
            await connection.query(
                `SELECT r.*,a.name AS administrator_name,COALESCE(o.date,(SELECT d.date FROM deleted_orders d WHERE d.store_id=? AND d.order_id=r.order_id ORDER BY d.deleted_at DESC LIMIT 1)) AS order_date,o.order_id AS live_order_id,(SELECT d.order_id FROM deleted_orders d WHERE d.store_id=? AND d.order_id=r.order_id LIMIT 1) AS archived_order_id,COALESCE(o.customer_name,(SELECT d.customer_name FROM deleted_orders d WHERE d.store_id=? AND d.order_id=r.order_id ORDER BY d.deleted_at DESC LIMIT 1)) AS context_customer_name,COALESCE(o.nomorator,(SELECT d.nomorator FROM deleted_orders d WHERE d.store_id=? AND d.order_id=r.order_id ORDER BY d.deleted_at DESC LIMIT 1)) AS context_nomorator${modern ? ',t.title AS type_title' : ''} FROM activity r LEFT JOIN administrator a ON a.administrator_id=r.administrator_id LEFT JOIN orders o ON o.order_id=r.order_id AND o.store_id=? ${modern ? 'LEFT JOIN activity_types t ON t.id=r.activity_type_id' : ''} WHERE r.store_id=? AND r.activity_id IN (?)`,
                [store, store, store, store, store, store, ids]
            )
        )[0];
    },

    async archives(store, ids, connection = db) {
        if (!ids.length) return [];
        return (
            await connection.query(
                'SELECT r.*,a.name AS deleted_by_name FROM deleted_orders r LEFT JOIN administrator a ON a.administrator_id=r.deleted_by WHERE r.store_id=? AND r.order_id IN (?)',
                [store, ids]
            )
        )[0];
    },

    async archiveItems(store, ids, connection = db, schema = ActivityReport.schemaFor(connection)) {
        if (!ids.length) return [];
        const columns = await schema.columns('deleted_order_items'),
            variants =
                columns.has('product_variant_id') &&
                (await Variant.isAvailable(connection, schema)),
            material = columns.has('laser_product_id'),
            sort = columns.has('deleted_order_item_id')
                ? 'i.deleted_order_item_id'
                : 'i.order_item_id';
        return (
            await connection.query(
                `SELECT i.*,i.judul AS product_name${variants ? ',' + Variant.orderFields() : ''},${material ? 'laser.name' : 'NULL'} AS laser_material_name,(SELECT GROUP_CONCAT(f.name ORDER BY f.finishing_id SEPARATOR ', ') FROM finishings f WHERE f.store_id=? AND FIND_IN_SET(CAST(f.finishing_id AS BINARY),CAST(REPLACE(i.finishing,' ','') AS BINARY))) AS finishing_names FROM deleted_order_items i ${variants ? Variant.orderJoins('i') : ''} ${material ? 'LEFT JOIN products laser ON laser.product_id=i.laser_product_id AND laser.store_id=?' : ''} WHERE i.store_id=? AND i.order_id IN (?) ORDER BY ${sort}`,
                material ? [store, store, store, ids] : [store, store, ids]
            )
        )[0];
    },
};

module.exports = ActivityReport;
