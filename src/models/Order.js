const db = require('../config/db');
const Schema = require('./Schema');
const ProductFinishingPrice = require('./ProductFinishingPrice');
const ProductPriceTier = require('./ProductPriceTier');
const ProductVariant = require('./ProductVariant');

const schemas = new WeakMap();

const Order = {
    schemaFor(connection) {
        if (!schemas.has(connection)) schemas.set(connection, new Schema(connection));
        return schemas.get(connection);
    },

    async createOrder(data, connection = db) {
        const [result] = await connection.query(
            'INSERT INTO orders (store_id, nomorator, customer_name, nomor, total, deadline, user_id, system, date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [
                data.store_id,
                data.nomorator,
                data.customer_name,
                data.nomor,
                data.total,
                data.deadline,
                data.user_id,
                data.system,
                data.date,
            ]
        );
        return result.insertId;
    },

    async updateOrder(data, connection = db) {
        await connection.query(
            'UPDATE orders SET customer_name=?,nomor=?,deadline=?,user_id=?,date=?,system=? WHERE order_id=? AND store_id=?',
            [
                data.customer_name,
                data.nomor,
                data.deadline,
                data.user_id,
                data.date,
                data.system,
                data.order_id,
                data.store_id,
            ]
        );
        return true;
    },

    async deleteOrderDependencies(orderId, connection = db) {
        await connection.query('DELETE FROM note_orders WHERE order_id = ?', [orderId]);
        await connection.query('DELETE FROM diskon_order_items WHERE order_id = ?', [orderId]);
    },

    async archiveOrder(order, administratorId, date, connection = db) {
        await connection.query(
            'INSERT INTO deleted_orders (order_id, store_id, nomorator, nomor, customer_name, total, deadline, user_id, system, date, deleted_by, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [
                order.order_id,
                order.store_id,
                order.nomorator,
                order.nomor,
                order.customer_name,
                order.total,
                order.deadline,
                order.user_id,
                order.system,
                order.date,
                administratorId,
                date,
            ]
        );
    },

    async archiveOrderItems(orderId, connection = db) {
        const [items] = await connection.query('SELECT * FROM order_items WHERE order_id = ?', [orderId]);
        for (const item of items) {
            await connection.query(
                'INSERT INTO deleted_order_items (order_item_id, store_id, order_id, product_id, judul, finishing, size, quantity, unit, amount) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                [
                    item.order_item_id,
                    item.store_id,
                    item.order_id,
                    item.product_id,
                    item.judul,
                    item.finishing,
                    item.size,
                    item.quantity,
                    item.unit,
                    item.amount,
                ]
            );
        }
    },

    async deleteOrderAndItems(orderId, connection = db) {
        await connection.query('DELETE FROM order_items WHERE order_id = ?', [orderId]);
        await connection.query('DELETE FROM orders WHERE order_id = ?', [orderId]);
    },

    async getOrderById(id, connection = db) {
        const [rows] = await connection.query(
            `SELECT o.*, u.initial AS operator_initial
     FROM orders o
     JOIN users u ON o.user_id = u.user_id
     WHERE o.order_id = ?`,
            [id]
        );
        return rows[0] || null;
    },

    async getOneValue(id, column, connection = db) {
        const allowedColumns = [
            'store_id',
            'nomorator',
            'nomor',
            'customer_name',
            'total',
            'deadline',
            'user_id',
            'system',
            'date',
        ];
        if (!allowedColumns.includes(column)) {
            return '';
        }
        const [rows] = await connection.query(`SELECT \`${column}\` FROM orders WHERE order_id = ?`, [id]);
        return rows[0] ? rows[0][column] : '';
    },

    async getNoteOrder(data, connection = db) {
        const [rows] = await connection.query(
            'SELECT * FROM note_orders WHERE order_id = ? AND note_for = ? ORDER BY note_order_id DESC LIMIT 1',
            [data.order_id, data.note_for]
        );
        return rows[0] || null;
    },

    async getHistoryNameAndNomor(data, connection = db) {
        const keyword = `%${data.name}%`;
        const [rows] = await connection.query(
            'SELECT DISTINCT customer_name AS name, nomor FROM orders WHERE store_id = ? AND customer_name LIKE ? LIMIT 10',
            [data.store_id, keyword]
        );
        return rows;
    },

    async getLatestCustomerNote(orderId, connection = db) {
        const [rows] = await connection.query(
            "SELECT * FROM note_orders WHERE order_id = ? AND note_for = 'CTM' ORDER BY note_order_id DESC LIMIT 1",
            [orderId]
        );
        return rows[0] || {};
    },

    async updateNote(noteOrderId, note, connection = db) {
        await connection.query('UPDATE note_orders SET note = ? WHERE note_order_id = ?', [
            note,
            noteOrderId,
        ]);
        return true;
    },

    async updateNoteAndSession(noteOrderId, session, note, connection = db) {
        await connection.query(
            'UPDATE note_orders SET note = ?, session = ? WHERE note_order_id = ?',
            [note, session, noteOrderId]
        );
        return true;
    },

    async createNote(orderId, note, noteFor, connection = db) {
        await connection.query(
            'INSERT INTO note_orders (order_id, note, note_for) VALUES (?, ?, ?)',
            [orderId, note, noteFor]
        );
        return true;
    },

    async getOrderItem(id, store, lock = false, connection = db) {
        const [[row]] = await connection.query(
            'SELECT * FROM order_items WHERE order_item_id=? AND store_id=?' +
                (lock ? ' FOR UPDATE' : ''),
            [id, store]
        );
        return row || null;
    },

    async deleteOrderItem(orderItemId, storeId, connection = db) {
        await connection.query(
            'DELETE FROM order_items WHERE order_item_id = ? AND store_id = ?',
            [orderItemId, storeId]
        );
        return true;
    },

    async updateMaklun(d, connection = db, schema = Order.schemaFor(connection)) {
        const reset = await schema.has('order_items', 'maklun_process');
        const values = [
            ...(reset ? [d.store_id_maklun] : []),
            d.store_id_maklun,
            d.order_item_id,
            d.order_id,
            d.store_id,
            d.store_id_maklun,
            d.store_id_maklun,
        ];
        const [result] = await connection.query(
            `UPDATE order_items SET ${reset ? "maklun_process=CASE WHEN maklun=? THEN maklun_process ELSE 'BELUM' END," : ''}maklun=? WHERE order_item_id=? AND order_id=? AND store_id=? AND EXISTS(SELECT 1 FROM orders o WHERE o.order_id=order_items.order_id AND o.store_id=order_items.store_id) AND (?=0 OR EXISTS(SELECT 1 FROM stores s WHERE s.store_id=?))`,
            values
        );
        return result.affectedRows > 0;
    },

    async getOrderItemsWithDetails(orderId, connection = db, schema = Order.schemaFor(connection)) {
        const hasVariants = await ProductVariant.isAvailable(connection, schema);
        const hasMaterial = await schema.has('order_items', 'laser_product_id');
        const fields = hasVariants
            ? ',v.options_json AS variant_options_json,v.price AS variant_master_price,p.name AS variant_product_name,p.unit_type AS variant_unit_type,c.name AS variant_category_name'
            : '';
        const joins = hasVariants
            ? 'LEFT JOIN product_variants v ON v.id=oi.product_variant_id AND v.product_id=oi.product_id AND v.store_id=oi.store_id'
            : '';
        const [rows] = await connection.query(
            `SELECT oi.*,${hasMaterial ? 'laser.name' : 'NULL'} AS laser_material_name${fields},COALESCE(p.name,oi.judul) AS product_name,p.category_id,UPPER(COALESCE(c.name,'')) AS category,p.unit_type,p.price,
    COALESCE(d.diskon,0) AS diskon,COALESCE(s.name,'') AS maklun_store,
    COALESCE((SELECT GROUP_CONCAT(f.name SEPARATOR ' ') FROM finishings f WHERE FIND_IN_SET(f.finishing_id,REPLACE(oi.finishing,' ',''))>0),'-') AS finishing_names
    FROM order_items oi LEFT JOIN products p ON p.product_id=oi.product_id LEFT JOIN categories c ON c.category_id=p.category_id
    LEFT JOIN diskon_order_items d ON d.order_id=oi.order_id AND d.product_id=oi.product_id LEFT JOIN stores s ON s.store_id=oi.maklun ${joins}
    ${hasMaterial ? 'LEFT JOIN products laser ON laser.product_id=oi.laser_product_id AND laser.store_id=oi.store_id' : ''} WHERE oi.order_id=?`,
            [orderId]
        );
        return rows;
    },

    async cekOrderItem(
        order,
        judul,
        finishing,
        size,
        packageId = null,
        product = 0,
        unit = 0,
        matchPrice = false,
        material = null,
        connection = db,
        schema = Order.schemaFor(connection)
    ) {
        let sql =
                'SELECT order_item_id,quantity,unit,amount FROM order_items WHERE order_id=? AND judul=? AND finishing=? AND size=?',
            values = [order, judul, finishing, size];
        if (await ProductPriceTier.isAvailable(connection, schema))
            sql += ' AND tier_price_data IS NULL';
        if (packageId) {
            sql += ' AND product_finishing_price_id=? AND product_id=? AND unit=?';
            values.push(packageId, product, unit);
        } else {
            if (await ProductFinishingPrice.table(connection, schema))
                sql += ' AND product_finishing_price_id IS NULL';
            if (matchPrice) {
                sql += ' AND product_id=? AND unit=?';
                values.push(product, unit);
            }
        }
        if (await schema.has('order_items', 'laser_product_id')) {
            sql += ' AND laser_product_id <=> ?';
            values.push(material);
        }
        const [[row]] = await connection.query(sql, values);
        return row || null;
    },

    async createOrderItem(data, connection = db, schema = Order.schemaFor(connection)) {
        const fields = [
            'store_id',
            'order_id',
            'product_id',
            'judul',
            'size',
            'quantity',
            'unit',
            'amount',
            'finishing',
        ];
        const values = [
            data.store_id,
            data.order_id,
            data.product_id,
            data.judul,
            data.size,
            data.quantity,
            data.unit,
            data.amount,
            data.finishing_str,
        ];
        if (data.laser_product_id && (await schema.has('order_items', 'laser_product_id'))) {
            fields.push('laser_product_id');
            values.push(data.laser_product_id);
        } else if (data.product_finishing_price_id) {
            fields.push('product_finishing_price_id');
            values.push(data.product_finishing_price_id);
        }
        const [result] = await connection.query(
            `INSERT INTO order_items (${fields.join(',')}) VALUES (${fields.map(() => '?').join(',')})`,
            values
        );
        return result.insertId;
    },

    async updateOrderItem(data, connection = db) {
        await connection.query(
            'UPDATE order_items SET quantity = ?, unit = ?, amount = ? WHERE order_item_id = ?',
            [data.quantity, data.unit, data.amount, data.id]
        );
        return true;
    },

    async updateOrderTotal(id, value, connection = db) {
        await connection.query('UPDATE orders SET total = ? WHERE order_id = ?', [
            value,
            id,
        ]);
        return true;
    },

    async checkDiscount(orderId, productId, connection = db) {
        const [rows] = await connection.query(
            'SELECT 1 FROM diskon_order_items WHERE order_id = ? AND product_id = ?',
            [orderId, productId]
        );
        return rows.length > 0;
    },

    async updateDiscount(orderId, productId, value, connection = db) {
        await connection.query(
            'UPDATE diskon_order_items SET diskon = ? WHERE order_id = ? AND product_id = ?',
            [value, orderId, productId]
        );
    },

    async createDiscount(orderId, productId, value, connection = db) {
        await connection.query(
            'INSERT INTO diskon_order_items (order_id, product_id, diskon) VALUES (?, ?, ?)',
            [orderId, productId, value]
        );
    },

    async getDiscount(orderId, productId, connection = db) {
        const [rows] = await connection.query(
            'SELECT diskon FROM diskon_order_items WHERE order_id = ? AND product_id = ?',
            [orderId, productId]
        );
        return rows[0] ? rows[0].diskon : 0;
    },

    async getFilteredOrders(
        all,
        search,
        store,
        limit,
        start,
        end,
        system,
        categories = [],
        connection = db,
        schema = Order.schemaFor(connection)
    ) {
        let where = 'store_id=? AND date BETWEEN ? AND ?',
            values = [store, start, end];
        if (!all) {
            where += ' AND system=?';
            values.push(system);
        }
        if (search !== '') {
            const searchableItems = ['oi.judul LIKE ?', 'p.name LIKE ?'];
            if (await schema.has('order_items', 'product_variant_data'))
                searchableItems.push('oi.product_variant_data LIKE ?');
            if (
                (await schema.has('order_items', 'product_variant_id')) &&
                await schema.has(
                    'product_variants',
                    'id',
                    'product_id',
                    'store_id',
                    'options_json'
                )
            )
                searchableItems.push(
                    'EXISTS (SELECT 1 FROM product_variants pv WHERE pv.id=oi.product_variant_id AND pv.product_id=oi.product_id AND pv.store_id=oi.store_id AND pv.options_json LIKE ?)'
                );
            where += ` AND (customer_name LIKE ? OR nomorator LIKE ? OR EXISTS (SELECT 1 FROM order_items oi LEFT JOIN products p ON p.product_id=oi.product_id AND p.store_id=oi.store_id WHERE oi.order_id=orders.order_id AND oi.store_id=orders.store_id AND (${searchableItems.join(' OR ')})))`;
            values.push(
                '%' + search + '%',
                '%' + search + '%',
                ...searchableItems.map(() => '%' + search + '%')
            );
        }
        if (categories.length) {
            where += ` AND EXISTS(SELECT 1 FROM order_items oi JOIN products p ON p.product_id=oi.product_id AND p.store_id=oi.store_id JOIN categories c ON c.category_id=p.category_id AND c.store_id=p.store_id WHERE oi.order_id=orders.order_id AND oi.store_id=orders.store_id AND UPPER(TRIM(c.name)) IN (?))`;
            values.push(categories);
        }
        let query = `SELECT * FROM orders WHERE ${where} ORDER BY order_id DESC`;
        if (search === '' && limit > 0) {
            if (all) {
                query = `(SELECT * FROM orders WHERE ${where} AND system='OFFLINE' ORDER BY order_id DESC LIMIT ?) UNION ALL (SELECT * FROM orders WHERE ${where} AND system='ONLINE' ORDER BY order_id DESC LIMIT ?)`;
                values = [...values, Math.trunc(limit), ...values, Math.trunc(limit)];
            } else {
                query += ' LIMIT ?';
                values.push(Math.trunc(limit));
            }
        }
        const [rows] = await connection.query(query, values);
        return rows;
    },

    async getDetailedOrderByIntervalDate(
        storeId,
        startDate,
        endDate,
        connection = db,
        schema = Order.schemaFor(connection)
    ) {
        const variants =
            (await schema.has('product_variants')) &&
            (await schema.has('product_variant_components')) &&
            (await schema.has('order_items', 'product_variant_id', 'product_variant_data'));
        const material = await schema.has('order_items', 'laser_product_id');
        const variantFields = variants
            ? ', variant_master.options_json AS variant_options_json,variant_master.price AS variant_master_price,variant_product.name AS variant_product_name,variant_product.unit_type AS variant_unit_type,variant_category.name AS variant_category_name'
            : '';
        const variantJoins = variants
            ? 'LEFT JOIN product_variants variant_master ON variant_master.id=i.product_variant_id AND variant_master.product_id=i.product_id AND variant_master.store_id=i.store_id LEFT JOIN products variant_product ON variant_product.product_id=i.product_id AND variant_product.store_id=i.store_id LEFT JOIN categories variant_category ON variant_category.category_id=variant_product.category_id AND variant_category.store_id=i.store_id'
            : '';
        const materialJoin = material
            ? 'LEFT JOIN products laser ON laser.product_id=i.laser_product_id AND laser.store_id=i.store_id'
            : '';
        const [rows] = await connection.query(
            `SELECT i.*, ${material ? 'laser.name' : 'NULL'} AS laser_material_name${variantFields}, o.nomorator, o.customer_name, o.date, o.order_id, p.price, COALESCE(p.name,i.judul) AS product_name,
          COALESCE(
              (SELECT GROUP_CONCAT(f.name SEPARATOR ' ')
               FROM finishings f
               WHERE FIND_IN_SET(f.finishing_id, REPLACE(i.finishing, ' ', '')) > 0
              ), '-'
          ) AS finishing_names
       FROM order_items i
       ${materialJoin} ${variantJoins}
       INNER JOIN orders o ON i.order_id = o.order_id
       LEFT JOIN products p ON i.product_id = p.product_id
       WHERE o.store_id = ? AND o.date BETWEEN ? AND ?
       ORDER BY o.customer_name DESC`,
            [storeId, startDate, endDate]
        );
        return rows;
    },

    async getOrderArchive(storeId, startDate, endDate, connection = db) {
        const [rows] = await connection.query(
            `SELECT
        do.*,
        doi.*,
        a.name AS deleted_by_name,
        COALESCE(
            (
                SELECT GROUP_CONCAT(f.name SEPARATOR ' ')
                FROM finishings f
                WHERE FIND_IN_SET(f.finishing_id, REPLACE(doi.finishing, ' ', '')) > 0
            ),
            '-'
        ) AS finishing_names
     FROM deleted_orders do
     LEFT JOIN deleted_order_items doi
        ON doi.order_id = do.order_id
     LEFT JOIN administrator a
        ON a.administrator_id = do.deleted_by
     WHERE do.store_id = ?
     AND do.deleted_at BETWEEN ? AND ?
     ORDER BY do.deleted_at DESC, doi.deleted_order_item_id`,
            [storeId, startDate, endDate]
        );
        return rows;
    },

    async getOrderIdsByIntervalDate(storeId, startDate, endDate, connection = db) {
        const [rows] = await connection.query(
            'SELECT order_id FROM orders WHERE store_id = ? AND date BETWEEN ? AND ?',
            [storeId, startDate, endDate]
        );
        return rows.map((row) => row.order_id);
    },
};

module.exports = Order;