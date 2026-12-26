const db = require('../config/db');
const Variant = require('./ProductVariant');

const Meter = {
    async products(store, category, acrylic = false, connection = db) {
        const [rows] = await connection.query(
            `SELECT p.product_id,p.name,p.unit_type FROM products p JOIN categories c ON p.category_id=c.category_id WHERE ${acrylic ? "UPPER(TRIM(c.name))='AKRILIK' AND UPPER(TRIM(p.unit_type)) IN ('CM','CM2','M','M2')" : 'c.name=?'} AND p.store_id=?`,
            acrylic ? [store] : [category, store]
        );
        return rows;
    },

    async items(store, start, end, ids, strict = false, connection = db) {
        if (!ids.length) return [];
        const [rows] = await connection.query(
            `SELECT oi.product_id,oi.size,oi.quantity FROM order_items oi JOIN orders o ON oi.order_id=o.order_id ${strict ? 'AND oi.store_id=o.store_id' : ''} WHERE o.store_id=? AND o.date BETWEEN ? AND ? AND oi.product_id IN (?)`,
            [store, start, end, ids]
        );
        return rows;
    },

    async joinedProducts(store, start, end, group, connection = db) {
        const condition = {
            indoor: "c.name='INDOOR'",
            sublim: "c.name='SUBLIM' AND (p.name LIKE '%TRANSFERPAPER%' OR p.name LIKE '%PRINT PRES%')",
            dtf: "c.name IN ('DTF','DTF UV')",
        }[group];
        if (!condition) throw Error('Kelompok meteran tidak valid.');
        const [rows] = await connection.query(
            `SELECT p.product_id,p.name,p.unit_type,c.name AS category_name,oi_filtered.size,oi_filtered.quantity FROM products p JOIN categories c ON p.category_id=c.category_id LEFT JOIN(SELECT oi.product_id,oi.size,oi.quantity FROM order_items oi JOIN orders o ON oi.order_id=o.order_id WHERE o.store_id=? AND o.date BETWEEN ? AND ?) oi_filtered ON p.product_id=oi_filtered.product_id WHERE ${condition} AND p.store_id=?`,
            [store, start, end, store]
        );
        return rows;
    },

    async quantities(store, start, end, category, legacyOnly = '', connection = db) {
        const strict = ['AKRILIK', 'CETAKAN'].includes(category),
            categoryStore = ['LASER A3', 'CETAKAN'].includes(category);
        const [rows] = await connection.query(
            `SELECT p.name,COALESCE(SUM(oi_filtered.quantity),0) AS total_qty FROM products p JOIN categories c ON p.category_id=c.category_id ${categoryStore ? 'AND c.store_id=p.store_id' : ''} LEFT JOIN(SELECT oi.product_id,oi.quantity FROM order_items oi JOIN orders o ON oi.order_id=o.order_id ${strict ? 'AND oi.store_id=o.store_id' : ''} WHERE o.store_id=? AND o.date BETWEEN ? AND ? ${legacyOnly}) oi_filtered ON p.product_id=oi_filtered.product_id WHERE UPPER(TRIM(c.name))=? AND p.store_id=? ${category === 'AKRILIK' ? "AND UPPER(TRIM(p.unit_type))='PCS'" : ''} GROUP BY p.product_id,p.name ${category === 'CETAKAN' ? 'ORDER BY p.name ASC' : ''}`,
            [store, start, end, category, store]
        );
        return rows;
    },

    async accessories(store, start, end, legacyOnly, connection = db) {
        const [rows] = await connection.query(
            `SELECT p.name,SUM(oi.quantity) AS total_qty FROM order_items oi JOIN orders o ON o.order_id=oi.order_id AND o.store_id=oi.store_id JOIN products p ON p.product_id=oi.product_id AND p.store_id=oi.store_id JOIN categories c ON c.category_id=p.category_id AND c.store_id=p.store_id WHERE oi.store_id=? AND o.date BETWEEN ? AND ? AND UPPER(TRIM(c.name))='PELENGKAP' AND UPPER(TRIM(p.unit_type)) IN ('PCS','~') ${legacyOnly} GROUP BY p.product_id,p.name ORDER BY p.name`,
            [store, start, end]
        );
        return rows;
    },

    async conversionItems(store, start, end, ids, material, connection = db) {
        if (!ids.length) return [];
        const [rows] = await connection.query(
            `SELECT p.product_id,oi.quantity AS total_qty,oi.size,oi.finishing,${material ? 'oi.laser_product_id,laser.name AS laser_material_name' : 'NULL AS laser_product_id,NULL AS laser_material_name'} FROM order_items oi ${material ? 'LEFT JOIN products laser ON laser.product_id=oi.laser_product_id AND laser.store_id=oi.store_id' : ''} JOIN orders o ON oi.order_id=o.order_id JOIN products p ON oi.product_id=p.product_id JOIN categories c ON p.category_id=c.category_id AND c.store_id=p.store_id WHERE o.store_id=? AND o.date BETWEEN ? AND ? AND p.store_id=? AND p.product_id IN (?)`,
            [store, start, end, store, ids]
        );
        return rows;
    },

    async materials(store, start, end, connection = db) {
        const [rows] = await connection.query(
            `SELECT oi.product_id,oi.product_variant_id,oi.size,oi.quantity,oi.product_variant_data,${Variant.orderFields()} FROM order_items oi ${Variant.orderJoins()} JOIN orders o ON o.order_id=oi.order_id AND o.store_id=oi.store_id WHERE oi.store_id=? AND o.date BETWEEN ? AND ? AND (oi.product_variant_data IS NOT NULL OR variant_product.unit_type='KG') ORDER BY oi.order_item_id`,
            [store, start, end]
        );
        return rows;
    },

    async finishings(store, connection = db) {
        const [rows] = await connection.query(
            "SELECT finishing_id,name FROM finishings WHERE category_id IN (SELECT category_id FROM categories WHERE UPPER(TRIM(name))='TEKSTIL') AND store_id=? ORDER BY name",
            [store]
        );
        return rows;
    },

    async finishingItems(store, start, end, connection = db) {
        const [rows] = await connection.query(
            "SELECT oi.finishing,oi.quantity FROM order_items oi JOIN orders o ON oi.order_id=o.order_id WHERE o.store_id=? AND o.date BETWEEN ? AND ? AND oi.finishing IS NOT NULL AND oi.finishing!=''",
            [store, start, end]
        );
        return rows;
    },
};

module.exports = Meter;