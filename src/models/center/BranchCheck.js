const db = require('../../config/db');
const BusinessError = require('../../utils/BusinessError');

const BranchCheck = {
    async find(store, date, connection = db) {
        return (
            (
                await connection.query(
                    'SELECT b.*,a.name AS checked_by_name FROM branch_checks b LEFT JOIN administrator a ON a.administrator_id=b.checked_by WHERE b.store_id=? AND b.check_date=? LIMIT 1',
                    [store, date]
                )
            )[0][0] || null
        );
    },

    async owned(store, id, lock = false, connection = db) {
        const [[row]] = await connection.query(
            'SELECT b.*,s.name AS store_name FROM branch_checks b JOIN stores s ON s.store_id=b.store_id WHERE b.store_id=? AND b.id=?' +
                (lock ? ' FOR UPDATE' : ''),
            [store, id]
        );
        if (!row) throw new BusinessError('Pengecekan tidak tersedia pada toko ini.');
        return row;
    },

    async results(id, connection = db) {
        return (
            await connection.query(
                'SELECT checklist_item_id,checklist_group_id,status,notes FROM branch_check_results WHERE branch_check_id=?',
                [id]
            )
        )[0];
    },

    async photos(id, connection = db) {
        return (
            await connection.query(
                'SELECT id,img,checklist_item_id,checklist_group_id FROM branch_check_photos WHERE branch_check_id=? ORDER BY id',
                [id]
            )
        )[0];
    },

    async history(store, connection = db) {
        return (
            await connection.query(
                'SELECT b.id,b.check_date,b.checked_by,a.name AS checked_by_name,b.total_items,b.total_ok,b.total_not_ok FROM branch_checks b LEFT JOIN administrator a ON a.administrator_id=b.checked_by WHERE b.store_id=? ORDER BY b.check_date DESC LIMIT 10',
                [store]
            )
        )[0];
    },

    async count(store, connection = db) {
        return Number(
            (
                await connection.query('SELECT COUNT(*) n FROM branch_checks WHERE store_id=?', [
                    store,
                ])
            )[0][0].n
        );
    },

    async save(store, date, administrator, summary, entries, connection = db) {
        const ok = entries.filter((e) => e.status === 'ok').length,
            notOk = entries.filter((e) => e.status === 'not_ok').length;
        await connection.query(
            'INSERT INTO branch_checks(store_id,check_date,checked_by,summary,total_items,total_ok,total_not_ok) VALUES(?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE checked_by=VALUES(checked_by),summary=VALUES(summary),total_items=VALUES(total_items),total_ok=VALUES(total_ok),total_not_ok=VALUES(total_not_ok)',
            [store, date, administrator, summary, entries.length, ok, notOk]
        );
        const row = await BranchCheck.find(store, date, connection);
        for (const entry of entries) {
            const column = entry.kind === 'group' ? 'checklist_group_id' : 'checklist_item_id';
            await connection.query(
                `INSERT INTO branch_check_results(branch_check_id,${column},status,notes) VALUES(?,?,?,?) ON DUPLICATE KEY UPDATE status=VALUES(status),notes=VALUES(notes)`,
                [row.id, entry.id, entry.status, entry.notes]
            );
        }
        return row.id;
    },

    async addPhoto(check, item, group, img, connection = db) {
        const [result] = await connection.query(
            'INSERT INTO branch_check_photos(branch_check_id,checklist_item_id,checklist_group_id,img) VALUES(?,?,?,?)',
            [check, item, group, img]
        );
        return result.insertId;
    },

    async photo(store, id, connection = db) {
        const [[row]] = await connection.query(
            'SELECT p.*,b.store_id,b.check_date,s.name AS store_name FROM branch_check_photos p JOIN branch_checks b ON b.id=p.branch_check_id JOIN stores s ON s.store_id=b.store_id WHERE p.id=? AND b.store_id=? FOR UPDATE',
            [id, store]
        );
        if (!row) throw new BusinessError('Foto tidak tersedia pada toko ini.');
        return row;
    },

    async deletePhoto(id, connection = db) {
        await connection.query('DELETE FROM branch_check_photos WHERE id=?', [id]);
    },
};

module.exports = BranchCheck;
