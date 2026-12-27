const pool = require('../../config/db');
const Schema = require('../Schema');

const schemas = new WeakMap();

const OperationsReport = {
    schemaFor() {
        if (!schemas.has(pool)) schemas.set(pool, new Schema(pool));
        return schemas.get(pool);
    },

    async production(stores, period) {
        if (!stores.length) return [];
        const tracking = (await OperationsReport.schemaFor().has('products', 'track_stock'))
            ? 'p.track_stock=1'
            : "p.unit_type<>'~'";
        return (
            await pool.query(
                `SELECT p.name AS nama_barang,p.unit_type AS satuan,COALESCE(SUM(CASE WHEN p.unit_type IN ('M','M2') AND oi.size LIKE '%x%' THEN oi.quantity*CAST(SUBSTRING_INDEX(oi.size,'x',1) AS DECIMAL(10,4))*CAST(SUBSTRING_INDEX(oi.size,'x',-1) AS DECIMAL(10,4)) ELSE oi.quantity END),0) AS total_terjual,COALESCE(SUM(oi.amount),0) AS total_omset FROM products p JOIN order_items oi ON oi.product_id=p.product_id JOIN orders o ON o.order_id=oi.order_id WHERE ${tracking} AND o.date>=? AND o.date<? AND p.store_id IN (?) AND oi.store_id IN (?) AND o.store_id IN (?) GROUP BY p.name,p.unit_type ORDER BY total_omset DESC`,
                [period.from, period.until, stores, stores, stores]
            )
        )[0];
    },

    async analysis(access, p) {
        return (
            await pool.query(
                `SELECT s.store_id,s.name,s.branch,COALESCE(os.jumlahPesanan,0) AS jumlahPesanan,COALESCE(os.totalNominal,0) AS totalNominal,COALESCE(ps.pendapatan,0) AS pendapatan,COALESCE(os.belumBayar,0) AS belumBayar,COALESCE(os.dp,0) AS dp,COALESCE(os.lunas,0) AS lunas FROM stores s LEFT JOIN (SELECT o.store_id,COUNT(o.order_id) AS jumlahPesanan,SUM(o.total) AS totalNominal,COUNT(CASE WHEN pa.total_bayar IS NULL OR pa.total_bayar=0 THEN 1 END) AS belumBayar,COUNT(CASE WHEN pa.total_bayar>0 AND pa.total_bayar<o.total THEN 1 END) AS dp,COUNT(CASE WHEN pa.total_bayar>=o.total THEN 1 END) AS lunas FROM orders o LEFT JOIN (SELECT order_id,SUM(nominal) AS total_bayar FROM payment GROUP BY order_id) pa ON pa.order_id=o.order_id WHERE o.date BETWEEN ? AND ? GROUP BY o.store_id) os ON os.store_id=s.store_id LEFT JOIN (SELECT o.store_id,SUM(p.nominal) AS pendapatan FROM payment p JOIN orders o ON o.order_id=p.order_id WHERE p.date BETWEEN ? AND ? GROUP BY o.store_id) ps ON ps.store_id=s.store_id${access === 'ALL' ? '' : ' WHERE s.administrator=?'}`,
                [p.from, p.through, p.from, p.through, ...(access === 'ALL' ? [] : [access])]
            )
        )[0];
    },

    async receivables(access, store) {
        return (
            await pool.query(
                `SELECT o.order_id,o.store_id,o.customer_name AS nama,o.nomorator,o.nomor,o.total,o.user_id,o.date,IFNULL(u.initial,'') AS op_initial,CASE WHEN ps.lunas=1 THEN 0 ELSE o.total-IFNULL(ps.total_dp,0) END AS hutang FROM orders o LEFT JOIN (SELECT order_id,MAX(CASE WHEN status='LUNAS' THEN 1 ELSE 0 END) AS lunas,SUM(CASE WHEN status='DP' THEN nominal ELSE 0 END) AS total_dp FROM payment GROUP BY order_id) ps ON ps.order_id=o.order_id LEFT JOIN users u ON u.user_id=o.user_id JOIN stores s ON s.store_id=o.store_id WHERE 1=1${access === 'ALL' ? '' : ' AND s.administrator=?'}${store ? ' AND o.store_id=?' : ''} HAVING hutang>0 ORDER BY o.order_id DESC,o.nomor DESC`,
                [...(access === 'ALL' ? [] : [access]), ...(store ? [store] : [])]
            )
        )[0];
    },
};

module.exports = OperationsReport;
