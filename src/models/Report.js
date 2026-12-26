const db = require('../config/db');
const { integer } = require('../utils/orderValues');
const Schema = require('./Schema');

const schemas = new WeakMap();

const Report = {
    schemaFor(connection) {
        if (!schemas.has(connection)) schemas.set(connection, new Schema(connection));
        return schemas.get(connection);
    },

    toText(rows) {
        return rows.map((row) =>
            Object.fromEntries(
                Object.entries(row).map(([key, value]) => [key, value == null ? null : String(value)])
            )
        );
    },

    async hasVariants(schema) {
        return (
            (await schema.has('product_variants')) &&
            (await schema.has('product_variant_components')) &&
            (await schema.has('order_items', 'product_variant_id', 'product_variant_data'))
        );
    },

    async getMaklunPricing(schema) {
        const global =
            (await schema.has('global_products')) &&
            (await schema.has('global_product_variants')) &&
            (await schema.has('products', 'global_product_id')) &&
            (await schema.has('product_variants', 'global_variant_id'));
        const variants = global || (await Report.hasVariants(schema));
        return {
            fields: variants
                ? 'oi.product_variant_id,v.options_json AS variant_options_json'
                : 'NULL AS product_variant_id,NULL AS variant_options_json',
            price: global ? 'COALESCE(gv.maklun_price,gp.maklun_price,0)' : '0',
            joins:
                (variants
                    ? 'LEFT JOIN product_variants v ON v.id=oi.product_variant_id AND v.product_id=p.product_id AND v.store_id=p.store_id '
                    : '') +
                (global
                    ? 'LEFT JOIN global_products gp ON gp.id=p.global_product_id LEFT JOIN global_product_variants gv ON gv.id=v.global_variant_id AND gv.global_product_id=gp.id'
                    : ''),
        };
    },

    async getMaklun(connection, store, start, end, incoming, schema) {
        const pricing = await Report.getMaklunPricing(schema);
        const process = (await schema.has('order_items', 'maklun_process'))
            ? 'oi.maklun_process'
            : 'NULL';
        const sql = `SELECT oi.order_item_id,oi.order_id,o.nomorator,o.customer_name,u.initial AS operator_initial,${process} AS maklun_process,oi.judul,${incoming ? '' : 'oi.maklun,'}oi.product_id,oi.size,oi.quantity,oi.finishing,${incoming ? 'o.store_id,' : ''}o.date,o.deadline,${pricing.fields},COALESCE(p.name,oi.judul) AS product_name,p.unit_type,${pricing.price} AS reasonable_price,COALESCE(c.name,CASE WHEN oi.product_id IS NULL THEN 'FINISHING' END) AS category,s.name AS branch_name FROM order_items oi JOIN orders o ON o.order_id=oi.order_id LEFT JOIN users u ON u.user_id=o.user_id AND u.store_id=o.store_id LEFT JOIN products p ON p.product_id=oi.product_id ${pricing.joins} LEFT JOIN categories c ON c.category_id=p.category_id LEFT JOIN stores s ON s.store_id=${incoming ? 'o.store_id' : 'oi.maklun'} WHERE ${incoming ? 'oi.maklun=?' : 'o.store_id=? AND oi.maklun!=0'} AND o.date BETWEEN ? AND ? ORDER BY o.date ASC`;
        const [rows] = await connection.query({ sql, dateStrings: true }, [store, start, end]);
        return rows;
    },

    async getPaymentSummary(connection = db, storeId, today, startMonth, endMonth) {
        const sql = `SELECT
                SUM(CASE WHEN DATE(p.date) = ? THEN 1 ELSE 0 END) AS jml_harian,
                SUM(CASE WHEN DATE(p.date) = ? THEN p.nominal ELSE 0 END) AS nom_harian,
                COUNT(p.payment_id) AS jml_bulanan,
                SUM(p.nominal) AS nom_bulanan,
                SUM(CASE WHEN UPPER(p.payment_method) = 'CASH' THEN p.nominal ELSE 0 END) AS cash_total,
                SUM(CASE WHEN UPPER(p.payment_method) IN ('TF', 'TRANSFER') THEN p.nominal ELSE 0 END) AS tf_total
            FROM payment p
            JOIN orders o ON p.order_id = o.order_id
            WHERE o.store_id = ? AND p.date BETWEEN ? AND ?`;
        const [rows] = await connection.query({ sql, dateStrings: true }, [
            today,
            today,
            storeId,
            startMonth,
            endMonth,
        ]);
        return rows[0] || null;
    },

    async getProductSales(connection = db, storeId, start, end, schema = Report.schemaFor(connection)) {
        const tracked = (await schema.has('products', 'track_stock'))
            ? 'p.track_stock=1'
            : "p.unit_type<>'~'";
        const sql = `SELECT p.product_id,p.name,SUM(oi.quantity) AS total_qty,SUM(CASE WHEN (${tracked}) THEN oi.amount ELSE 0 END) AS total_omset FROM order_items oi JOIN orders o ON oi.order_id=o.order_id JOIN products p ON p.product_id=oi.product_id WHERE o.store_id=? AND o.date BETWEEN ? AND ? GROUP BY p.product_id,p.name`;
        const [rows] = await connection.query({ sql, dateStrings: true }, [storeId, start, end]);
        return rows;
    },

    async getUnusedProducts(connection = db, storeId, ids) {
        const sql = 'SELECT name FROM products WHERE store_id=? AND product_id NOT IN (?) LIMIT 3';
        const [rows] = await connection.query({ sql, dateStrings: true }, [
            storeId,
            ids.length ? ids.map(integer) : [0],
        ]);
        return rows;
    },

    async getDebtSummary(connection = db, storeId) {
        const sql = `SELECT COUNT(CASE WHEN IFNULL(p.lunas,0)=0 AND o.total>IFNULL(p.total_dp,0) THEN 1 END) AS count,SUM(CASE WHEN IFNULL(p.lunas,0)=0 AND o.total>IFNULL(p.total_dp,0) THEN o.total-IFNULL(p.total_dp,0) ELSE 0 END) AS amount FROM orders o LEFT JOIN (SELECT order_id,SUM(CASE WHEN status='DP' THEN nominal ELSE 0 END) AS total_dp,MAX(CASE WHEN status='LUNAS' THEN 1 ELSE 0 END) AS lunas FROM payment GROUP BY order_id) p ON p.order_id=o.order_id WHERE o.store_id=?`;
        const [rows] = await connection.query({ sql, dateStrings: true }, [storeId]);
        return rows[0] || null;
    },

    async getLatestFinance(connection = db, storeId) {
        const sql =
            'SELECT omset_offline, omset_online FROM finance WHERE store_id=? ORDER BY date DESC LIMIT 1';
        const [rows] = await connection.query({ sql, dateStrings: true }, [storeId]);
        return rows[0] || null;
    },

    async getTopPickupUser(connection = db, storeId, startMonth, endMonth) {
        const sql = `SELECT u.name FROM projects p
            JOIN users u ON p.user_id = u.user_id
            WHERE u.store_id=? AND p.process='DIAMBIL' AND p.date BETWEEN ? AND ?
            GROUP BY p.user_id
            ORDER BY COUNT(*) DESC LIMIT 1`;
        const [rows] = await connection.query({ sql, dateStrings: true }, [
            storeId,
            startMonth,
            endMonth,
        ]);
        return rows[0] || null;
    },

    async getTopOrderUser(connection = db, storeId, startMonth, endMonth) {
        const sql = `SELECT u.name FROM orders o
            JOIN users u ON o.user_id=u.user_id
            WHERE u.store_id=? AND o.date BETWEEN ? AND ?
            GROUP BY o.user_id
            ORDER BY COUNT(*) DESC LIMIT 1`;
        const [rows] = await connection.query({ sql, dateStrings: true }, [
            storeId,
            startMonth,
            endMonth,
        ]);
        return rows[0] || null;
    },

    async getReceivables(connection = db, storeId) {
        const sql = `SELECT
                o.order_id,
                o.customer_name AS nama,
                o.nomorator,
                o.nomor,
                o.total,
                o.user_id,
                o.date,
                IFNULL(u.initial, '') AS op_initial,
                CASE
                WHEN ps.lunas = 1 THEN 0
                ELSE o.total - IFNULL(ps.total_dp, 0)
                END AS hutang
            FROM orders o
            LEFT JOIN (
                SELECT
                    order_id,
                    MAX(CASE WHEN status = 'LUNAS' THEN 1 ELSE 0 END) AS lunas,
                    SUM(CASE WHEN status = 'DP' THEN nominal ELSE 0 END) AS total_dp
                FROM payment
                GROUP BY order_id
            ) ps ON o.order_id = ps.order_id
            LEFT JOIN users u ON o.user_id = u.user_id
            WHERE o.store_id = ?
            HAVING hutang > 0
            ORDER BY o.order_id DESC, o.nomor DESC`;
        const [rows] = await connection.query({ sql, dateStrings: true }, [storeId]);
        return rows;
    },

    async getPaymentsByIntervalDate(connection = db, storeId, startDate, endDate) {
        const sql = `SELECT
                p.order_id,
                o.nomorator,
                o.customer_name,
                o.system,
                p.nominal,
                p.payment_method,
                p.status,
                p.date AS payment_date,
                o.date AS order_date
            FROM payment p
            JOIN orders o ON p.order_id = o.order_id
            WHERE o.store_id = ? AND p.date BETWEEN ? AND ?
            ORDER BY o.system ASC, p.date ASC`;
        const [rows] = await connection.query({ sql, dateStrings: true }, [
            storeId,
            startDate,
            endDate,
        ]);
        return rows;
    },

    async getFirstPayments(connection = db, ids) {
        if (!ids.length) return [];
        const sql = `WITH ranked_payments AS (SELECT order_id,nominal,payment_method,date,ROW_NUMBER() OVER(PARTITION BY order_id ORDER BY date ASC) AS rn,COUNT(*) OVER(PARTITION BY order_id) AS total_frekuensi_bayar FROM payment WHERE order_id IN (?)) SELECT order_id,nominal AS dp_nominal,payment_method AS dp_method,date AS dp_date,total_frekuensi_bayar FROM ranked_payments WHERE rn=1`;
        const [rows] = await connection.query({ sql, dateStrings: true }, [ids.map(integer)]);
        return rows;
    },

    async getOrderChart30(connection = db, storeId) {
        const sql = `SELECT
                DATE(o.date) AS tanggal,
                COUNT(DISTINCT o.order_id) AS jumlah_order,
                COALESCE(SUM(p.nominal),0) AS total_order
            FROM orders o
            LEFT JOIN payment p ON p.order_id = o.order_id
            WHERE o.store_id = ?
                AND o.date >= CURDATE() - INTERVAL 30 DAY
            GROUP BY tanggal
            ORDER BY tanggal ASC`;
        const [rows] = await connection.query({ sql, dateStrings: true }, [storeId]);
        return rows;
    },

    async getPaymentChart365(connection = db, storeId) {
        const sql = `SELECT
                DATE_FORMAT(p.date, '%Y-%m') AS bulan,
                COUNT(DISTINCT o.order_id) AS jumlah_order,
                SUM(p.nominal) AS total_order
            FROM orders o
            JOIN payment p ON o.order_id = p.order_id
            WHERE o.store_id = ?
                AND p.date >= CURDATE() - INTERVAL 1 YEAR
            GROUP BY bulan
            ORDER BY bulan ASC`;
        const [rows] = await connection.query({ sql, dateStrings: true }, [storeId]);
        return rows;
    },

    async getPaymentTotals(connection = db, storeId) {
        const sql = `SELECT
                SUM(CASE WHEN p.date >= CURDATE() - INTERVAL 30 DAY THEN p.nominal ELSE 0 END ) AS total30,
                SUM(CASE WHEN DATE(p.date) = CURDATE() THEN p.nominal ELSE 0 END ) AS total_today
            FROM payment p
            JOIN orders o ON o.order_id = p.order_id
            WHERE o.store_id = ?`;
        const [rows] = await connection.query({ sql, dateStrings: true }, [storeId]);
        return rows[0] || null;
    },

    async getTopCustomer(connection = db, storeId) {
        const sql = `SELECT
                o.customer_name,
                SUM(p.nominal) AS total
            FROM orders o
            JOIN payment p ON o.order_id = p.order_id
            WHERE o.store_id = ?
                AND p.date >= CURDATE() - INTERVAL 30 DAY
            GROUP BY o.customer_name
            ORDER BY total DESC
            LIMIT 1`;
        const [rows] = await connection.query({ sql, dateStrings: true }, [storeId]);
        return rows[0] || null;
    },

    async getTransactionOrders(connection = db, storeId, start, end, search) {
        const filter = search !== '' ? 'AND (o.nomorator=? OR o.customer_name LIKE ?)' : '';
        const sql = `SELECT o.order_id,o.nomorator,o.nomor,o.customer_name,o.date,o.total,o.system,u.name AS operator FROM orders o LEFT JOIN users u ON o.user_id=u.user_id WHERE o.store_id=? AND o.date BETWEEN ? AND ? ${filter} ORDER BY o.system ASC,o.order_id DESC`;
        const values = [storeId, start, end];
        if (search !== '') values.push(search, '%' + search + '%');
        const [rows] = await connection.query({ sql, dateStrings: true }, values);
        return rows;
    },

    async getTransactionItems(connection = db, ids) {
        if (!ids.length) return [];
        const sql = `SELECT oi.order_id,oi.maklun,oi.judul,oi.finishing,oi.size,oi.quantity,oi.unit,oi.amount,oi.product_id,(SELECT GROUP_CONCAT(fp.name SEPARATOR ', ') FROM finishings fp WHERE FIND_IN_SET(fp.finishing_id,REPLACE(oi.finishing,' ',''))) AS finishing_names,COALESCE(c.name,CASE WHEN oi.product_id IS NULL THEN 'FINISHING' END) AS category FROM order_items oi LEFT JOIN products p ON oi.product_id=p.product_id LEFT JOIN categories c ON p.category_id=c.category_id WHERE oi.order_id IN (?)`;
        const [rows] = await connection.query({ sql, dateStrings: true }, [ids.map(integer)]);
        return Report.toText(rows);
    },

    async getOrderPayments(connection = db, ids) {
        if (!ids.length) return [];
        const sql = 'SELECT * FROM payment WHERE order_id IN (?)';
        const [rows] = await connection.query({ sql, dateStrings: true }, [ids.map(integer)]);
        return Report.toText(rows);
    },

    async getOrderTransfers(connection = db, ids) {
        if (!ids.length) return [];
        const sql = 'SELECT order_id,transfer_id,img,date FROM transfers WHERE order_id IN (?)';
        const [rows] = await connection.query({ sql, dateStrings: true }, [ids.map(integer)]);
        return Report.toText(rows);
    },

    async getOrderNotes(connection = db, ids) {
        if (!ids.length) return [];
        const sql = "SELECT order_id,note FROM note_orders WHERE note_for='OP' AND order_id IN (?)";
        const [rows] = await connection.query({ sql, dateStrings: true }, [ids.map(integer)]);
        return Report.toText(rows);
    },

    async getReceiverCounts(connection = db, storeId, startDate, endDate) {
        const sql = `SELECT o.user_id, COUNT(*) as total
            FROM orders o
            WHERE o.store_id = ? AND o.date BETWEEN ? AND ?
            GROUP BY o.user_id`;
        const [rows] = await connection.query({ sql, dateStrings: true }, [
            storeId,
            startDate,
            endDate,
        ]);
        return rows;
    },

    async getPickupCounts(connection = db, storeId, startDate, endDate) {
        const sql = `SELECT p.user_id, COUNT(*) as total
            FROM projects p
            JOIN users u ON p.user_id = u.user_id
            WHERE u.store_id = ? AND p.date BETWEEN ? AND ? AND p.process = 'DIAMBIL'
            GROUP BY p.user_id`;
        const [rows] = await connection.query({ sql, dateStrings: true }, [
            storeId,
            startDate,
            endDate,
        ]);
        return rows;
    },

    async getSettingCounts(connection = db, storeId, startDate, endDate) {
        const sql = `SELECT o.user_id, COUNT(DISTINCT o.order_id) AS total
            FROM orders o
            JOIN order_items oi ON oi.order_id = o.order_id
            JOIN products p ON p.product_id = oi.product_id
            WHERE o.store_id = ?
            AND p.store_id = ?
            AND p.name = 'SETTING'
            AND o.date BETWEEN ? AND ?
            GROUP BY o.user_id`;
        const [rows] = await connection.query({ sql, dateStrings: true }, [
            storeId,
            storeId,
            startDate,
            endDate,
        ]);
        return rows;
    },

    async getEmployeeActivityCounts(connection = db, storeId, startDate, endDate) {
        const sql = `SELECT 'receiver' AS activity,o.user_id,COUNT(*) AS total
                FROM orders o
                WHERE o.store_id=? AND o.date BETWEEN ? AND ?
                GROUP BY o.user_id
            UNION ALL
            SELECT 'pickup' AS activity,p.user_id,COUNT(*) AS total
                FROM projects p
                JOIN users u ON u.user_id=p.user_id
                WHERE u.store_id=? AND p.date BETWEEN ? AND ? AND p.process='DIAMBIL'
                GROUP BY p.user_id
            UNION ALL
            SELECT 'setting' AS activity,o.user_id,
                COALESCE(SUM(CAST(oi.size AS DECIMAL(15,4))*oi.quantity),0) AS total
                FROM orders o
                JOIN order_items oi ON oi.order_id=o.order_id
                JOIN products p ON p.product_id=oi.product_id
                WHERE o.store_id=? AND p.store_id=? AND p.name='SETTING'
                    AND o.date BETWEEN ? AND ?
                GROUP BY o.user_id`;
        const [rows] = await connection.query({ sql, dateStrings: true }, [
            storeId,
            startDate,
            endDate,
            storeId,
            startDate,
            endDate,
            storeId,
            storeId,
            startDate,
            endDate,
        ]);
        return rows;
    },

    async getUserPayments(connection = db, storeId, startDate, endDate) {
        const sql = `SELECT p.nominal,p.order_id,o.order_id,o.user_id
            FROM payment p
            JOIN orders o ON FIND_IN_SET(o.order_id,p.order_id)
            WHERE p.store_id=? AND o.store_id=? AND p.date BETWEEN ? AND ?`;
        const [rows] = await connection.query({ sql, dateStrings: true }, [
            storeId,
            storeId,
            startDate,
            endDate,
        ]);
        return rows;
    },

    async getUserPaymentsFast(connection = db, storeId, startDate, endDate) {
        const sql =
            'SELECT nominal,order_id FROM payment WHERE store_id=? AND date BETWEEN ? AND ?';
        const [payments] = await connection.query({ sql, dateStrings: true }, [
            storeId,
            startDate,
            endDate,
        ]);
        const paymentOrderIds = payments.map((payment) =>
            String(payment.order_id ?? '')
                .split(',')
                .map((value) => value.trim())
                .filter((value) => /^[1-9][0-9]*$/.test(value))
        );
        const orderIds = [...new Set(paymentOrderIds.flat())];
        if (!orderIds.length) return [];

        const usersByOrder = new Map();
        const orderSql = 'SELECT order_id,user_id FROM orders WHERE store_id=? AND order_id IN (?)';
        for (let offset = 0; offset < orderIds.length; offset += 500) {
            const batch = orderIds.slice(offset, offset + 500);
            const [orders] = await connection.query({ sql: orderSql, dateStrings: true }, [
                storeId,
                batch,
            ]);
            for (const order of orders) {
                usersByOrder.set(String(order.order_id), order.user_id);
            }
        }

        const result = [];
        payments.forEach((payment, index) => {
            for (const orderId of paymentOrderIds[index]) {
                if (!usersByOrder.has(orderId)) continue;
                result.push({
                    nominal: payment.nominal,
                    order_id: orderId,
                    user_id: usersByOrder.get(orderId),
                });
            }
        });
        return result;
    },

    async getMaklunFileCounts(connection = db, ids, schema = Report.schemaFor(connection)) {
        if (!ids.length || !(await schema.has('order_maklun_files'))) return null;
        const sql =
            'SELECT order_id,SUM(ready=1) AS file_count,SUM(ready=0) AS pending_count FROM order_maklun_files WHERE order_id IN (?) GROUP BY order_id';
        const [rows] = await connection.query({ sql, dateStrings: true }, [ids]);
        return rows;
    },

    async getMaklunIn(connection = db, storeId, start, end, schema = Report.schemaFor(connection)) {
        return Report.getMaklun(connection, storeId, start, end, true, schema);
    },

    async getMaklunOut(connection = db, storeId, start, end, schema = Report.schemaFor(connection)) {
        return Report.getMaklun(connection, storeId, start, end, false, schema);
    },

    async getMaklunFinishingNames(connection = db, ids) {
        if (!ids.length) return [];
        const sql = 'SELECT finishing_id,name FROM finishings WHERE finishing_id IN (?)';
        const [rows] = await connection.query({ sql, dateStrings: true }, [ids.map(integer)]);
        return rows;
    },

    async getMaklunFinishingPrices(connection = db, ids, schema = Report.schemaFor(connection)) {
        if (!ids.length) return [];
        const sql = 'SELECT finishing_id,unit_type FROM finishings WHERE finishing_id IN (?)';
        const [finishings] = await connection.query({ sql, dateStrings: true }, [ids.map(integer)]);

        const available =
            (await schema.has('global_finishings')) &&
            (await schema.has('finishings', 'global_finishing_id'));
        let prices = [];
        if (available) {
            const priceSql =
                'SELECT f.finishing_id,g.maklun_price FROM finishings f JOIN global_finishings g ON g.id=f.global_finishing_id WHERE f.finishing_id IN (?)';
            [prices] = await connection.query({ sql: priceSql, dateStrings: true }, [
                ids.map(integer),
            ]);
        }

        const map = new Map(prices.map((row) => [row.finishing_id, row.maklun_price]));
        return finishings.map((row) => ({
            ...row,
            reasonable_price: map.get(row.finishing_id) ?? 0,
        }));
    },
};

module.exports = Report;