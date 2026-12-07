const db = require('../config/db');

const Schema = require('./Schema');
const { saveStockTracking } = require('../utils/productStock');

async function writeCatalog(table, key, data, updating) {
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();
        const id = table === 'products' ? data.id : data.finishing_id;
        if (updating) {
            const [[row]] = await connection.query(
                `SELECT ${key} FROM ${table} WHERE ${key}=? AND store_id=? FOR UPDATE`,
                [id, data.store_id]
            );
            if (!row) {
                await connection.rollback();
                return false;
            }
            await connection.query(
                `UPDATE ${table} SET category_id=?,name=?,price=?,unit_type=? WHERE ${key}=? AND store_id=?`,
                [data.category_id, data.name, data.price, data.unit, id, data.store_id]
            );
            await saveStockTracking(connection, new Schema(connection), table, id, data);
        } else {
            const [result] = await connection.query(
                `INSERT INTO ${table} (store_id,category_id,name,price,unit_type) VALUES (?,?,?,?,?)`,
                [data.store_id, data.category_id, data.name, data.price, data.unit]
            );
            await saveStockTracking(
                connection,
                new Schema(connection),
                table,
                result.insertId,
                data
            );
        }
        await connection.commit();
        return true;
    } catch (e) {
        await connection.rollback();
        throw e;
    } finally {
        connection.release();
    }
}

const createProduct = (data) => writeCatalog('products', 'product_id', data, false);

const createFinishing = (data) => writeCatalog('finishings', 'finishing_id', data, false);

const updateProduct = (data) => writeCatalog('products', 'product_id', data, true);

const updateFinishing = (data) => writeCatalog('finishings', 'finishing_id', data, true);

async function getProductByStoreId(storeId) {
    const [rows] = await db.query(
        `SELECT
        p.*,
        c.name AS category
     FROM products p
     LEFT JOIN categories c
         ON c.category_id = p.category_id
     WHERE p.store_id = ?
     LIMIT 1`,
        [storeId]
    );
    return rows;
}

async function getProductById(id) {
    const [rows] = await db.query(
        `SELECT
        p.*,
        c.name AS category
     FROM products p
     LEFT JOIN categories c
         ON c.category_id = p.category_id
     WHERE p.product_id = ?
     LIMIT 1`,
        [id]
    );
    return rows[0] || null;
}

async function getFinishingByStoreId(storeId) {
    const [rows] = await db.query(
        `SELECT
        f.*,
        c.name AS category
     FROM finishings f
     LEFT JOIN categories c
         ON c.category_id = f.category_id
     WHERE f.store_id = ?`,
        [storeId]
    );
    return rows;
}

async function getCategoryByStoreId(storeId) {
    const [rows] = await db.query('SELECT * FROM categories WHERE store_id = ?', [storeId]);
    return rows;
}

async function getProductByCategoryId(categoryId, storeId) {
    const [rows] = await db.query('SELECT * FROM products WHERE category_id = ? AND store_id = ?', [
        categoryId,
        storeId,
    ]);
    return rows;
}

async function getFinishingByCategoryId(categoryId, storeId) {
    const [rows] = await db.query(
        'SELECT * FROM finishings WHERE category_id = ? AND store_id = ?',
        [categoryId, storeId]
    );
    return rows;
}

async function getProductByNameAndStore(name, storeId) {
    const [rows] = await db.query(
        'SELECT p.*, c.name AS category FROM products p LEFT JOIN categories c ON c.category_id = p.category_id WHERE p.name = ? AND p.store_id = ? LIMIT 1',
        [name, storeId]
    );
    return rows[0] || null;
}

async function getOneValue(id, column) {
    const allowedColumns = ['price', 'reasonable_price', 'failed_price', 'name', 'store_id'];

    if (!allowedColumns.includes(column)) {
        return '';
    }

    const [rows] = await db.query(`SELECT \`${column}\` FROM orders WHERE order_id = ?`, [id]);
    return rows[0] ? rows[0][column] : '';
}

async function deleteProductById(data) {
    const [result] = await db.query(
        'DELETE FROM products WHERE product_id = ? AND store_id = ? LIMIT 1',
        [data.id, data.store_id]
    );
    return result.affectedRows > 0;
}

async function getMaterialUsageByIntervalDate(storeId, startDate, endDate, connection = db) {
    const tracked = (await new Schema(connection).has('products', 'track_stock'))
        ? 'p.track_stock=1'
        : "p.unit_type<>'~'";
    const [rows] = await connection.query(
        `SELECT
        p.product_id,
        p.name AS nama_barang,
        p.unit_type AS satuan,
        COALESCE(
            SUM(
                CASE
                    WHEN p.unit_type IN ('M', 'M2') AND oi.size LIKE '%x%'
                    THEN oi.quantity * CAST(SUBSTRING_INDEX(oi.size, 'x', 1) AS DECIMAL(10,4)) * CAST(SUBSTRING_INDEX(oi.size, 'x', -1) AS DECIMAL(10,4))
                    WHEN p.unit_type IN ('M', 'M2')
                    THEN oi.quantity
                    ELSE oi.quantity
                END
            ), 0
        ) AS total_pemakaian
     FROM products p
     INNER JOIN order_items oi ON oi.product_id = p.product_id AND oi.store_id = ?
     INNER JOIN orders o ON o.order_id = oi.order_id AND o.store_id = ?
     WHERE
        p.store_id = ?
        AND (${tracked})
        AND DATE(o.date) BETWEEN ? AND ?
     GROUP BY p.product_id
     ORDER BY p.category_id DESC, p.name ASC`,
        [storeId, storeId, storeId, startDate, endDate]
    );
    return rows;
}

async function getProductByPlaceholders(ids) {
    if (!ids.length) {
        return [];
    }

    const [rows] = await db.query('SELECT product_id, name FROM products WHERE product_id IN (?)', [
        ids,
    ]);
    return rows;
}

async function updateStock(id, quantity, storeId) {
    const [result] = await db.query(
        'UPDATE products SET stock = ? WHERE product_id = ? AND store_id = ?',
        [quantity, id, storeId]
    );
    return result.affectedRows > 0;
}

async function updateStockFinishing(id, quantity, storeId) {
    const [result] = await db.query(
        'UPDATE finishings SET stock = ? WHERE finishing_id = ? AND store_id = ?',
        [quantity, id, storeId]
    );
    return result.affectedRows > 0;
}

async function getStockByProductId(productId) {
    const [rows] = await db.query('SELECT stock FROM products WHERE product_id = ? LIMIT 1', [
        productId,
    ]);
    return rows[0] ? Number(rows[0].stock) : 0;
}

async function getFinishingStockByProductId(finishingId) {
    const [rows] = await db.query('SELECT stock FROM finishings WHERE finishing_id = ? LIMIT 1', [
        finishingId,
    ]);
    return rows[0] ? Number(rows[0].stock) : 0;
}

async function reduceStock(quantity, productId) {
    const [result] = await db.query('UPDATE products SET stock = stock - ? WHERE product_id = ?', [
        quantity,
        productId,
    ]);
    return result.affectedRows > 0;
}

async function reduceFinishingStock(quantity, finishingId) {
    const [result] = await db.query(
        'UPDATE finishings SET stock = stock - ? WHERE finishing_id = ?',
        [quantity, finishingId]
    );
    return result.affectedRows > 0;
}

async function addStock(quantity, productId) {
    const [result] = await db.query('UPDATE products SET stock = stock + ? WHERE product_id = ?', [
        quantity,
        productId,
    ]);
    return result.affectedRows > 0;
}

async function addFinishingStock(quantity, finishingId) {
    const [result] = await db.query(
        'UPDATE finishings SET stock = stock + ? WHERE finishing_id = ?',
        [quantity, finishingId]
    );
    return result.affectedRows > 0;
}

function productSearch(storeId, search, withVariants) {
    const words = String(search).trim().split(/\s+/u).filter(Boolean);
    if (!words.length) return ['1=1', []];
    const names = words.map(() => 'p.name LIKE ?').join(' AND ');
    const values = words.map((word) => '%' + word + '%');
    if (!withVariants) return ['(' + names + ')', values];
    const variants = words
        .map(
            () =>
                "(p.name LIKE ? OR LOWER(JSON_UNQUOTE(JSON_EXTRACT(v.options_json,'$.*'))) LIKE LOWER(?))"
        )
        .join(' AND ');
    return [
        `((${names}) OR EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id=p.product_id AND v.store_id=? AND ${variants}))`,
        [...values, storeId, ...values.flatMap((value) => [value, value])],
    ];
}

async function countProducts(storeId, search, categoryId = 0, withVariants = false) {
    const [filter, params] = productSearch(storeId, search, withVariants);
    const [[row]] = await db.query(
        `SELECT COUNT(*) AS total FROM products p WHERE p.store_id=? AND ${filter} AND (?=0 OR p.category_id=?)`,
        [storeId, ...params, categoryId, categoryId]
    );
    return Number(row?.total || 0);
}

async function getProductByPagination(
    storeId,
    page,
    search,
    limit,
    categoryId = 0,
    withVariants = false
) {
    const [filter, params] = productSearch(storeId, search, withVariants);
    const [rows] = await db.query(
        `SELECT p.*,c.name AS category FROM products p LEFT JOIN categories c ON p.category_id=c.category_id AND c.store_id=?
    WHERE p.store_id=? AND ${filter} AND (?=0 OR p.category_id=?) ORDER BY p.product_id DESC LIMIT ? OFFSET ?`,
        [storeId, storeId, ...params, categoryId, categoryId, limit, (page - 1) * limit]
    );
    return rows;
}

module.exports = {
    createProduct,
    createFinishing,
    updateProduct,
    updateFinishing,
    getProductByStoreId,
    getProductById,
    getFinishingByStoreId,
    getCategoryByStoreId,
    getProductByCategoryId,
    getFinishingByCategoryId,
    getProductByNameAndStore,
    getOneValue,
    deleteProductById,
    getMaterialUsageByIntervalDate,
    getProductByPlaceholders,
    updateStock,
    updateStockFinishing,
    getStockByProductId,
    getFinishingStockByProductId,
    reduceStock,
    reduceFinishingStock,
    addStock,
    addFinishingStock,
    countProducts,
    getProductByPagination,
};
