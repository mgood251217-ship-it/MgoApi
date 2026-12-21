const db = require('../config/db');
const BusinessError = require('../utils/BusinessError');
const { dateTime } = require('../utils/orderValues');
async function access(order, store, write = false) {
    const [[row]] = await db.query(
        'SELECT o.order_id,o.store_id,o.nomorator,s.name AS store_name FROM orders o LEFT JOIN stores s ON s.store_id=o.store_id WHERE o.order_id=?',
        [order]
    );
    if (
        !row ||
        (Number(row.store_id) !== Number(store) &&
            (write ||
                !(
                    await db.query(
                        'SELECT 1 FROM order_items WHERE order_id=? AND maklun=? LIMIT 1',
                        [order, store]
                    )
                )[0].length))
    ) {
        const error = new BusinessError('Lampiran order tidak tersedia untuk cabang ini.');
        error.status = 403;
        throw error;
    }
    return { ...row, can_upload: Number(row.store_id) === Number(store) };
}
async function list(order, source) {
    return (
        await db.query(
            {
                sql: 'SELECT id,name,mime_type,size,ready,created_at FROM order_maklun_files WHERE order_id=? AND (ready=1 OR ?=1) ORDER BY id DESC',
                dateStrings: true,
            },
            [order, Number(source)]
        )
    )[0];
}
async function find(id, order) {
    return (
        await db.query('SELECT * FROM order_maklun_files WHERE id=? AND order_id=?', [id, order])
    )[0][0];
}
async function findPending(order, user, name, size) {
    const [[row]] = await db.query(
        'SELECT id,name,size,ready,upload_url FROM order_maklun_files WHERE order_id=? AND user_id=? AND ready=0 AND upload_url IS NOT NULL AND CAST(name AS BINARY)=CAST(? AS BINARY) AND size=? ORDER BY id DESC LIMIT 1',
        [order, user, name, size]
    );
    return row;
}
async function destinations(order, source) {
    const [rows] = await db.query(
        'SELECT DISTINCT maklun AS store_id FROM order_items WHERE order_id=? AND store_id=? AND maklun>0',
        [order, source]
    );
    return rows.map((row) => Number(row.store_id));
}
async function insert(data, startedAt) {
    const [result] = await db.query('INSERT INTO order_maklun_files SET ?', [
        { ...data, created_at: dateTime(startedAt) },
    ]);
    return result.insertId;
}
async function complete(id) {
    await db.query('UPDATE order_maklun_files SET ready=1,upload_url=NULL WHERE id=?', [id]);
}
async function remove(id) {
    await db.query('DELETE FROM order_maklun_files WHERE id=?', [id]);
}
module.exports = { access, list, find, findPending, destinations, insert, complete, remove };
