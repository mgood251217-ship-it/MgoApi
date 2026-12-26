const db = require('../config/db');
const { dateTime } = require('../utils/orderValues');
const Schema = require('./Schema');

const schemas = new WeakMap();
const typeCache = new WeakMap();

const Notification = {
    schemaFor(connection) {
        if (!schemas.has(connection)) schemas.set(connection, new Schema(connection));
        return schemas.get(connection);
    },

    parseData(value) {
        try {
            const data = typeof value === 'string' ? JSON.parse(value) : value;
            return data && typeof data === 'object' ? data : {};
        } catch {
            return {};
        }
    },

    async isAvailable(connection = db, schema = Notification.schemaFor(connection)) {
        return (
            (await schema.has('notification_types')) && (await schema.has('store_notifications'))
        );
    },

    async getType(code, connection = db) {
        if (!typeCache.has(connection)) typeCache.set(connection, new Map());
        const types = typeCache.get(connection);
        if (types.has(code)) return types.get(code);
        const [[row]] = await connection.query('SELECT id FROM notification_types WHERE code=?', [
            code,
        ]);
        if (row) types.set(code, row);
        return row || null;
    },

    async create(code, store, source, order, item, data = null, connection = db) {
        const type = await Notification.getType(code, connection);
        if (!type) throw Error('Jenis notifikasi belum tersedia. Jalankan notifications.sql.');
        const [row] = await connection.query(
            'INSERT INTO store_notifications (notification_type_id,store_id,source_store_id,order_id,order_item_id,data,created_at) VALUES (?,?,?,?,?,?,?)',
            [type.id, store, source, order, item, data ? JSON.stringify(data) : null, dateTime()]
        );
        return row.insertId;
    },

    async summary(store, connection = db) {
        const [[row]] = await connection.query(
            `SELECT COUNT(CASE WHEN read_at IS NULL THEN 1 END) AS unread_count,
      COALESCE(MAX(id),0) AS latest_id FROM store_notifications WHERE store_id=?`,
            [store]
        );
        return { unread_count: Number(row.unread_count), latest_id: Number(row.latest_id) };
    },

    async listing(store, before, limit, connection = db) {
        const [rows] = await connection.query(
            {
                sql: `SELECT n.*,t.code,t.title,t.message_template,
      s.name AS source_store,o.nomorator,o.date AS order_date,
      COALESCE(p.name,oi.judul) AS product_name,oi.quantity,
      CASE WHEN o.order_id IS NOT NULL AND
        ((t.code='MAKLUN_IN' AND oi.maklun=n.store_id)
        OR (t.code='MAKLUN_PROCESS' AND oi.maklun=n.source_store_id)
        OR (t.code='MAKLUN_FILE' AND EXISTS(SELECT 1 FROM order_items fi WHERE fi.order_id=n.order_id AND fi.store_id=o.store_id AND fi.maklun=n.store_id))) THEN 1 ELSE 0 END AS active
      FROM store_notifications n JOIN notification_types t ON t.id=n.notification_type_id
      LEFT JOIN stores s ON s.store_id=n.source_store_id
      LEFT JOIN orders o ON o.order_id=n.order_id AND o.store_id=CASE WHEN t.code='MAKLUN_PROCESS' THEN n.store_id ELSE n.source_store_id END
      LEFT JOIN order_items oi ON oi.order_item_id=n.order_item_id AND oi.order_id=o.order_id AND oi.store_id=o.store_id
      LEFT JOIN products p ON p.product_id=oi.product_id AND p.store_id=o.store_id
      WHERE n.store_id=? ${before ? 'AND n.id<?' : ''} ORDER BY n.id DESC LIMIT ?`,
                dateStrings: true,
            },
            before ? [store, before, limit + 1] : [store, limit + 1]
        );
        return rows;
    },

    // Nama diambil sekaligus per halaman, bukan per notifikasi.
    async centerContext(rows, connection = db) {
        const ids = {},
            context = {};
        for (const row of rows) {
            const data = Notification.parseData(row.data);
            if (data.administrator_id == null) continue;
            for (const key of ['administrator', 'user', 'product', 'from_store', 'to_store']) {
                const id = Number(data[key + '_id']);
                if (id > 0) (ids[key] ??= new Set()).add(id);
            }
            if (row.order_id) (ids.order ??= new Set()).add(Number(row.order_id));
        }
        const tables = {
            administrator: ['administrator', 'administrator_id'],
            user: ['users', 'user_id'],
            product: ['products', 'product_id'],
            from_store: ['stores', 'store_id'],
            to_store: ['stores', 'store_id'],
        };
        for (const [key, [table, column]] of Object.entries(tables)) {
            if (!ids[key]?.size) continue;
            const [records] = await connection.query(
                `SELECT ${column} AS id,name FROM ${table} WHERE ${column} IN (?)`,
                [[...ids[key]]]
            );
            context[key] = Object.fromEntries(records.map((row) => [row.id, row.name]));
        }
        context.order = {};
        for (const table of ['orders', 'deleted_orders']) {
            if (!ids.order?.size) break;
            const [records] = await connection.query(
                `SELECT order_id,store_id,nomorator FROM ${table} WHERE order_id IN (?)${table === 'deleted_orders' ? ' ORDER BY deleted_at DESC' : ''}`,
                [[...ids.order]]
            );
            for (const row of records) {
                context.order[row.store_id + ':' + row.order_id] ??= row.nomorator;
                ids.order.delete(Number(row.order_id));
            }
        }
        return context;
    },

    async markRead(store, id, all, connection = db) {
        await connection.query(
            `UPDATE store_notifications SET read_at=COALESCE(read_at,?) WHERE store_id=? AND id ${all ? '<=' : '='} ?`,
            [dateTime(), store, id]
        );
        if (all) return true;
        const [[row]] = await connection.query(
            'SELECT id FROM store_notifications WHERE store_id=? AND id=?',
            [store, id]
        );
        return Boolean(row);
    },
};

module.exports = Notification;
