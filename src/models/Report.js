const pool = require('../config/db');
const { integer } = require('../utils/orderValues');
const Report = {

    toText(rows) {
        return rows.map((row) =>
            Object.fromEntries(
                Object.entries(row).map(([key, value]) => [
                    key,
                    value == null ? null : String(value),
                ])
            )
        );
    },

    async getMaklunPricing() {
        return {
            fields: 'oi.product_variant_id,v.options_json AS variant_options_json',
            price: 'COALESCE(gv.maklun_price,gp.maklun_price,0)',
            joins:
                'LEFT JOIN product_variants v ON v.id=oi.product_variant_id AND v.product_id=p.product_id AND v.store_id=p.store_id ' +
                'LEFT JOIN global_products gp ON gp.id=p.global_product_id LEFT JOIN global_product_variants gv ON gv.id=v.global_variant_id AND gv.global_product_id=gp.id',
        };
    },

    async getMaklun(store, start, end, incoming) {
        const pricing = await Report.getMaklunPricing();
        const process = 'oi.maklun_process';
        const sql = `SELECT oi.order_item_id,oi.order_id,o.user_id AS order_user_id,o.nomorator,o.customer_name,u.initial AS operator_initial,${process} AS maklun_process,oi.judul,${incoming ? '' : 'oi.maklun,'}oi.product_id,oi.size,oi.quantity,oi.finishing,${incoming ? 'o.store_id,' : ''}o.date,o.deadline,${pricing.fields},COALESCE(p.name,oi.judul) AS product_name,p.unit_type,${pricing.price} AS reasonable_price,COALESCE(c.name,CASE WHEN oi.product_id IS NULL THEN 'FINISHING' END) AS category,s.name AS branch_name FROM order_items oi JOIN orders o ON o.order_id=oi.order_id LEFT JOIN users u ON u.user_id=o.user_id AND u.store_id=o.store_id LEFT JOIN products p ON p.product_id=oi.product_id ${pricing.joins} LEFT JOIN categories c ON c.category_id=p.category_id LEFT JOIN stores s ON s.store_id=${incoming ? 'o.store_id' : 'oi.maklun'} WHERE ${incoming ? 'oi.maklun=?' : 'o.store_id=? AND oi.maklun!=0'} AND o.date BETWEEN ? AND ? ORDER BY o.date ASC`;
        const [rows] = await pool.query({ sql, dateStrings: true }, [store, start, end]);
        return rows;
    },

    async getMaklunOutByUser(storeId, userId, start, end) {
        const pricing = await Report.getMaklunPricing();
        const sql = `SELECT
                oi.order_item_id,
                oi.order_id,
                o.user_id AS order_user_id,
                o.nomorator,
                o.customer_name,
                oi.maklun_process,
                oi.judul,
                oi.maklun,
                oi.product_id,
                oi.size,
                oi.quantity,
                oi.finishing,
                o.date,
                o.deadline,
                ${pricing.fields},
                COALESCE(p.name,oi.judul) AS product_name,
                p.unit_type,
                ${pricing.price} AS reasonable_price,
                COALESCE(c.name,CASE WHEN oi.product_id IS NULL THEN 'FINISHING' END) AS category,
                s.name AS branch_name
            FROM order_items oi
            JOIN orders o ON o.order_id=oi.order_id AND o.store_id=oi.store_id
            LEFT JOIN products p ON p.product_id=oi.product_id
            ${pricing.joins}
            LEFT JOIN categories c ON c.category_id=p.category_id
            LEFT JOIN stores s ON s.store_id=oi.maklun
            WHERE o.store_id=?
                AND o.user_id=?
                AND oi.maklun!=0
                AND o.date >= ?
                AND o.date < ?
            ORDER BY o.date DESC, oi.order_item_id DESC`;
        const [rows] = await pool.query({ sql, dateStrings: true }, [
            storeId,
            userId,
            start,
            end,
        ]);
        return rows;
    },

    async getPaymentSummary(storeId, today, startMonth, endMonth) {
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
        const [rows] = await pool.query({ sql, dateStrings: true }, [
            today,
            today,
            storeId,
            startMonth,
            endMonth,
        ]);
        return rows[0] || null;
    },

    async getProductSales(storeId, start, end) {
        const sql = `SELECT p.product_id,p.name,SUM(oi.quantity) AS total_qty,SUM(CASE WHEN p.track_stock=1 THEN oi.amount ELSE 0 END) AS total_omset FROM order_items oi JOIN orders o ON oi.order_id=o.order_id JOIN products p ON p.product_id=oi.product_id WHERE o.store_id=? AND o.date BETWEEN ? AND ? GROUP BY p.product_id,p.name`;
        const [rows] = await pool.query({ sql, dateStrings: true }, [storeId, start, end]);
        return rows;
    },

    async getUnusedProducts(storeId, ids) {
        const sql = 'SELECT name FROM products WHERE store_id=? AND product_id NOT IN (?) LIMIT 3';
        const [rows] = await pool.query({ sql, dateStrings: true }, [
            storeId,
            ids.length ? ids.map(integer) : [0],
        ]);
        return rows;
    },

    async getDebtSummary(storeId) {
        const sql = `SELECT COUNT(CASE WHEN IFNULL(p.lunas,0)=0 AND o.total>IFNULL(p.total_dp,0) THEN 1 END) AS count,SUM(CASE WHEN IFNULL(p.lunas,0)=0 AND o.total>IFNULL(p.total_dp,0) THEN o.total-IFNULL(p.total_dp,0) ELSE 0 END) AS amount FROM orders o LEFT JOIN (SELECT order_id,SUM(CASE WHEN status='DP' THEN nominal ELSE 0 END) AS total_dp,MAX(CASE WHEN status='LUNAS' THEN 1 ELSE 0 END) AS lunas FROM payment GROUP BY order_id) p ON p.order_id=o.order_id WHERE o.store_id=?`;
        const [rows] = await pool.query({ sql, dateStrings: true }, [storeId]);
        return rows[0] || null;
    },

    async getLatestFinance(storeId) {
        const sql =
            'SELECT omset_offline, omset_online FROM finance WHERE store_id=? ORDER BY date DESC LIMIT 1';
        const [rows] = await pool.query({ sql, dateStrings: true }, [storeId]);
        return rows[0] || null;
    },

    async getTopPickupUser(storeId, startMonth, endMonth) {
        const sql = `SELECT u.name FROM projects p
            JOIN users u ON p.user_id = u.user_id
            WHERE u.store_id=? AND p.process='DIAMBIL' AND p.date BETWEEN ? AND ?
            GROUP BY p.user_id
            ORDER BY COUNT(*) DESC LIMIT 1`;
        const [rows] = await pool.query({ sql, dateStrings: true }, [
            storeId,
            startMonth,
            endMonth,
        ]);
        return rows[0] || null;
    },

    async getTopOrderUser(storeId, startMonth, endMonth) {
        const sql = `SELECT u.name FROM orders o
            JOIN users u ON o.user_id=u.user_id
            WHERE u.store_id=? AND o.date BETWEEN ? AND ?
            GROUP BY o.user_id
            ORDER BY COUNT(*) DESC LIMIT 1`;
        const [rows] = await pool.query({ sql, dateStrings: true }, [
            storeId,
            startMonth,
            endMonth,
        ]);
        return rows[0] || null;
    },

    async getReceivables(storeId) {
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
        const [rows] = await pool.query({ sql, dateStrings: true }, [storeId]);
        return rows;
    },

    async getReceivablesByUser(storeId, userId) {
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
                AND o.user_id = ?
            HAVING hutang > 0
            ORDER BY o.order_id DESC, o.nomor DESC`;
        const [rows] = await pool.query({ sql, dateStrings: true }, [storeId, userId]);
        return rows;
    },

    async getUnpickedOrdersByUser(storeId, userId, page, limit) {
        const where = `FROM orders o
            LEFT JOIN (
                SELECT order_id,
                    COALESCE(SUM(nominal),0) AS total_paid,
                    MAX(CASE WHEN status='LUNAS' THEN 1 ELSE 0 END) AS is_lunas,
                    MAX(CASE WHEN status='LUNAS' THEN payment_method ELSE NULL END) AS lunas_method
                FROM payment
                GROUP BY order_id
            ) payment ON payment.order_id=o.order_id
            JOIN projects p ON p.project_id = (
                SELECT latest.project_id
                FROM projects latest
                WHERE latest.order_id = o.order_id
                ORDER BY latest.date DESC, latest.project_id DESC
                LIMIT 1
            )
            WHERE o.store_id = ?
                AND o.user_id = ?
                AND COALESCE(p.process, '') <> 'DIAMBIL'
                AND o.date >= DATE_SUB(CURDATE(), INTERVAL 7 DAY)`;
        const params = [storeId, userId];
        const [[count]] = await pool.query(
            `SELECT COUNT(*) AS total ${where}`,
            params
        );
        const [rows] = await pool.query(
            `SELECT
                o.order_id,
                o.customer_name AS nama,
                o.nomorator,
                o.nomor,
                o.date,
                o.deadline,
                o.total,
                COALESCE(payment.total_paid,0) AS total_paid,
                COALESCE(payment.is_lunas,0) AS is_lunas,
                payment.lunas_method,
                p.status,
                p.process,
                p.date AS project_date,
                p.user_id AS project_user_id
            ${where}
            ORDER BY o.date DESC, o.order_id DESC
            LIMIT ? OFFSET ?`,
            [...params, limit, (page - 1) * limit]
        );
        return { data: rows, total: Number(count.total) };
    },

    async getPaymentsByIntervalDate(storeId, startDate, endDate) {
        const sql = `SELECT
                p.order_id,
                o.nomorator,
                o.customer_name,
                o.\`system\`,
                p.nominal,
                p.payment_method,
                p.status,
                p.date AS payment_date,
                o.date AS order_date
            FROM payment p
            JOIN orders o ON p.order_id = o.order_id
            WHERE o.store_id = ? AND p.date BETWEEN ? AND ?
            ORDER BY o.\`system\` ASC, p.date ASC`;
        const [rows] = await pool.query({ sql, dateStrings: true }, [storeId, startDate, endDate]);
        return rows;
    },

    async getMonthlyTransactionSummary(storeId, startDate, endDate) {
        const sql = `WITH daily AS (
            SELECT
                DATE(p.date) AS tanggal,
                COALESCE(SUM(p.nominal),0) AS total_nominal,
                COUNT(DISTINCT p.order_id) AS jumlah_order,
                COUNT(*) AS jumlah_transaksi,
                COALESCE(SUM(CASE WHEN UPPER(TRIM(p.payment_method)) IN ('TF','TRANSFER') THEN p.nominal ELSE 0 END),0) AS TF,
                COALESCE(SUM(CASE WHEN UPPER(TRIM(p.payment_method)) IN ('TF','TRANSFER') THEN 0 ELSE p.nominal END),0) AS CASH
            FROM payment p
            JOIN orders o ON p.order_id=o.order_id
            WHERE o.store_id=? AND p.date BETWEEN ? AND ?
            GROUP BY DATE(p.date)
        )
        SELECT
            tanggal,total_nominal,jumlah_order,jumlah_transaksi,CASH,TF,
            SUM(total_nominal) OVER() AS total_bulan,
            SUM(TF) OVER() AS total_bulan_tf,
            SUM(CASH) OVER() AS total_bulan_cash,
            SUM(jumlah_transaksi) OVER() AS total_transaksi_all
        FROM daily
        ORDER BY tanggal`;
        const [rows] = await pool.query({ sql, dateStrings: true }, [storeId, startDate, endDate]);
        return rows;
    },

    async getSettlementTransactions(storeId, startDate, endDate) {
        const sql = `WITH payment_history AS (
            SELECT
                payment_id, order_id, nominal, payment_method, date, status,
                COUNT(*) OVER(PARTITION BY order_id) AS total_frekuensi_bayar,
                ROW_NUMBER() OVER(PARTITION BY order_id ORDER BY date ASC, payment_id ASC) AS first_rn,
                ROW_NUMBER() OVER(PARTITION BY order_id ORDER BY date DESC, payment_id DESC) AS latest_rn
            FROM payment
            WHERE order_id IN (
                SELECT DISTINCT p.order_id
                FROM payment p
                JOIN orders o ON p.order_id = o.order_id
                WHERE o.store_id = ? 
                AND p.date BETWEEN ? AND ?
                AND UPPER(TRIM(p.status)) != 'DP'
            )
        )
        SELECT
            o.order_id, o.nomorator, o.customer_name, o.\`system\`,
            c.nominal, c.payment_method, c.status,
            c.date AS payment_date, o.date AS order_date,
            c.total_frekuensi_bayar,
            f.nominal AS dp_nominal, f.payment_method AS dp_method, f.date AS dp_date
        FROM orders o
        JOIN payment_history c ON c.order_id = o.order_id AND c.latest_rn = 1
        JOIN payment_history f ON f.order_id = o.order_id AND f.first_rn = 1
        WHERE o.store_id = ?
        AND c.date BETWEEN ? AND ?
        AND UPPER(TRIM(c.status)) != 'DP'
        AND (DATE(c.date) > DATE(o.date) OR c.total_frekuensi_bayar > 1)
        ORDER BY o.\`system\` ASC, c.date ASC`;

        const [rows] = await pool.query({ sql, dateStrings: true }, [
            storeId, startDate, endDate,
            storeId, startDate, endDate
        ]);
        return rows;
    },


    async getFirstPayments(ids) {
        if (!ids.length) return [];
        const sql = `WITH ranked_payments AS (SELECT order_id,nominal,payment_method,date,ROW_NUMBER() OVER(PARTITION BY order_id ORDER BY date ASC) AS rn,COUNT(*) OVER(PARTITION BY order_id) AS total_frekuensi_bayar FROM payment WHERE order_id IN (?)) SELECT order_id,nominal AS dp_nominal,payment_method AS dp_method,date AS dp_date,total_frekuensi_bayar FROM ranked_payments WHERE rn=1`;
        const [rows] = await pool.query({ sql, dateStrings: true }, [ids.map(integer)]);
        return rows;
    },

    async getOrderChart30(storeId) {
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
        const [rows] = await pool.query({ sql, dateStrings: true }, [storeId]);
        return rows;
    },

    async getPaymentChart365(storeId) {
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
        const [rows] = await pool.query({ sql, dateStrings: true }, [storeId]);
        return rows;
    },

    async getPaymentTotals(storeId) {
        const sql = `SELECT
                SUM(CASE WHEN p.date >= CURDATE() - INTERVAL 30 DAY THEN p.nominal ELSE 0 END ) AS total30,
                SUM(CASE WHEN DATE(p.date) = CURDATE() THEN p.nominal ELSE 0 END ) AS total_today
            FROM payment p
            JOIN orders o ON o.order_id = p.order_id
            WHERE o.store_id = ?`;
        const [rows] = await pool.query({ sql, dateStrings: true }, [storeId]);
        return rows[0] || null;
    },

    async getTopCustomer(storeId) {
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
        const [rows] = await pool.query({ sql, dateStrings: true }, [storeId]);
        return rows[0] || null;
    },

    async getTransactionOrders(storeId, start, end, search) {
        const filter = search !== '' ? 'AND (o.nomorator=? OR o.customer_name LIKE ?)' : '';
        const sql = `SELECT o.order_id,o.nomorator,o.nomor,o.customer_name,o.date,o.total,o.\`system\`,u.name AS operator FROM orders o LEFT JOIN users u ON o.user_id=u.user_id WHERE o.store_id=? AND o.date BETWEEN ? AND ? ${filter} ORDER BY o.\`system\` ASC,o.order_id DESC`;
        const values = [storeId, start, end];
        if (search !== '') values.push(search, '%' + search + '%');
        const [rows] = await pool.query({ sql, dateStrings: true }, values);
        return rows;
    },

    async getTransactionItems(ids) {
        if (!ids.length) return [];
        const sql = `SELECT oi.order_id,oi.maklun,oi.judul,oi.finishing,oi.size,oi.quantity,oi.unit,oi.amount,oi.product_id,(SELECT GROUP_CONCAT(fp.name SEPARATOR ', ') FROM finishings fp WHERE FIND_IN_SET(fp.finishing_id,REPLACE(oi.finishing,' ',''))) AS finishing_names,COALESCE(c.name,CASE WHEN oi.product_id IS NULL THEN 'FINISHING' END) AS category FROM order_items oi LEFT JOIN products p ON oi.product_id=p.product_id LEFT JOIN categories c ON p.category_id=c.category_id WHERE oi.order_id IN (?)`;
        const [rows] = await pool.query({ sql, dateStrings: true }, [ids.map(integer)]);
        return Report.toText(rows);
    },

    async getOrderPayments(ids) {
        if (!ids.length) return [];
        const sql = 'SELECT * FROM payment WHERE order_id IN (?)';
        const [rows] = await pool.query({ sql, dateStrings: true }, [ids.map(integer)]);
        return Report.toText(rows);
    },

    async getOrderTransfers(ids) {
        if (!ids.length) return [];
        const sql = 'SELECT order_id,transfer_id,img,date FROM transfers WHERE order_id IN (?)';
        const [rows] = await pool.query({ sql, dateStrings: true }, [ids.map(integer)]);
        return Report.toText(rows);
    },

    async getOrderNotes(ids) {
        if (!ids.length) return [];
        const sql = "SELECT order_id,note FROM note_orders WHERE note_for='OP' AND order_id IN (?)";
        const [rows] = await pool.query({ sql, dateStrings: true }, [ids.map(integer)]);
        return Report.toText(rows);
    },

    async getReceiverCounts(storeId, startDate, endDate) {
        const sql = `SELECT o.user_id, COUNT(*) as total
            FROM orders o
            WHERE o.store_id = ? AND o.date BETWEEN ? AND ?
            GROUP BY o.user_id`;
        const [rows] = await pool.query({ sql, dateStrings: true }, [storeId, startDate, endDate]);
        return rows;
    },

    async getPickupCounts(storeId, startDate, endDate) {
        const sql = `SELECT p.user_id, COUNT(*) as total
            FROM projects p
            JOIN users u ON p.user_id = u.user_id
            WHERE u.store_id = ? AND p.date BETWEEN ? AND ? AND p.process = 'DIAMBIL'
            GROUP BY p.user_id`;
        const [rows] = await pool.query({ sql, dateStrings: true }, [storeId, startDate, endDate]);
        return rows;
    },

    async getSettingCounts(storeId, startDate, endDate) {
        const sql = `SELECT o.user_id, COUNT(DISTINCT o.order_id) AS total
            FROM orders o
            JOIN order_items oi ON oi.order_id = o.order_id
            JOIN products p ON p.product_id = oi.product_id
            WHERE o.store_id = ?
            AND p.store_id = ?
            AND p.name = 'SETTING'
            AND o.date BETWEEN ? AND ?
            GROUP BY o.user_id`;
        const [rows] = await pool.query({ sql, dateStrings: true }, [
            storeId,
            storeId,
            startDate,
            endDate,
        ]);
        return rows;
    },

    async getEmployeeActivityCounts(storeId, startDate, endDate) {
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
        const [rows] = await pool.query({ sql, dateStrings: true }, [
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

    async getEmployeeActivityCountsByUser(storeId, userId, startDate, endDate) {
        const sql = `SELECT 'receiver' AS activity,o.user_id,COUNT(*) AS total
                FROM orders o
                WHERE o.store_id=? AND o.user_id=? AND o.date BETWEEN ? AND ?
                GROUP BY o.user_id
            UNION ALL
            SELECT 'pickup' AS activity,p.user_id,COUNT(*) AS total
                FROM projects p
                JOIN users u ON u.user_id=p.user_id
                WHERE u.store_id=? AND p.user_id=? AND p.date BETWEEN ? AND ?
                    AND p.process='DIAMBIL'
                GROUP BY p.user_id
            UNION ALL
            SELECT 'setting' AS activity,o.user_id,
                COALESCE(SUM(CAST(oi.size AS DECIMAL(15,4))*oi.quantity),0) AS total
                FROM orders o
                JOIN order_items oi ON oi.order_id=o.order_id
                JOIN products p ON p.product_id=oi.product_id
                WHERE o.store_id=? AND o.user_id=? AND p.store_id=? AND p.name='SETTING'
                    AND o.date BETWEEN ? AND ?
                GROUP BY o.user_id`;
        const [rows] = await pool.query({ sql, dateStrings: true }, [
            storeId,
            userId,
            startDate,
            endDate,
            storeId,
            userId,
            startDate,
            endDate,
            storeId,
            userId,
            storeId,
            startDate,
            endDate,
        ]);
        return rows;
    },

    async getUserPayments(storeId, startDate, endDate) {
        const sql = `SELECT p.nominal,p.order_id,o.order_id,o.user_id
            FROM payment p
            JOIN orders o ON FIND_IN_SET(o.order_id,p.order_id)
            WHERE p.store_id=? AND o.store_id=? AND p.date BETWEEN ? AND ?`;
        const [rows] = await pool.query({ sql, dateStrings: true }, [
            storeId,
            storeId,
            startDate,
            endDate,
        ]);
        return rows;
    },

    async getUserPaymentsFast(storeId, startDate, endDate) {
        const sql =
            'SELECT nominal,order_id FROM payment WHERE store_id=? AND date BETWEEN ? AND ?';
        const [payments] = await pool.query({ sql, dateStrings: true }, [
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
            const [orders] = await pool.query({ sql: orderSql, dateStrings: true }, [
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

    async getMaklunFileCounts(ids) {
        if (!ids.length) return null;
        const sql =
            'SELECT order_id,SUM(ready=1) AS file_count,SUM(ready=0) AS pending_count FROM order_maklun_files WHERE order_id IN (?) GROUP BY order_id';
        const [rows] = await pool.query({ sql, dateStrings: true }, [ids]);
        return rows;
    },

    async getMaklunIn(storeId, start, end) {
        return Report.getMaklun(storeId, start, end, true);
    },

    async getMaklunOut(storeId, start, end) {
        return Report.getMaklun(storeId, start, end, false);
    },

    async getMaklunFinishingNames(ids) {
        if (!ids.length) return [];
        const sql = 'SELECT finishing_id,name FROM finishings WHERE finishing_id IN (?)';
        const [rows] = await pool.query({ sql, dateStrings: true }, [ids.map(integer)]);
        return rows;
    },

    async getMaklunFinishingPrices(ids) {
        if (!ids.length) return [];
        const sql = 'SELECT finishing_id,unit_type FROM finishings WHERE finishing_id IN (?)';
        const [finishings] = await pool.query({ sql, dateStrings: true }, [ids.map(integer)]);

        let prices = [];
        const priceSql =
            'SELECT f.finishing_id,g.maklun_price FROM finishings f JOIN global_finishings g ON g.id=f.global_finishing_id WHERE f.finishing_id IN (?)';
        [prices] = await pool.query({ sql: priceSql, dateStrings: true }, [ids.map(integer)]);

        const map = new Map(prices.map((row) => [row.finishing_id, row.maklun_price]));
        return finishings.map((row) => ({
            ...row,
            reasonable_price: map.get(row.finishing_id) ?? 0,
        }));
    },
};

module.exports = Report;
