const BusinessError = require('../../utils/BusinessError');
const specs = {
    table: ['checklist_tables', null, null],
    category: ['checklist_categories', 'table_id', 'table'],
    group: ['checklist_groups', 'category_id', 'category'],
    item: ['checklist_items', 'group_id', 'group'],
};
class Checklist {
    constructor(db) {
        this.db = db;
    }
    spec(type) {
        if (!Object.hasOwn(specs, type)) throw new BusinessError('Jenis checklist tidak valid.');
        return specs[type];
    }
    async rows(type) {
        const [table] = this.spec(type);
        return (
            await this.db.query(`SELECT * FROM ${table} WHERE is_active=1 ORDER BY sort_order,id`)
        )[0];
    }
    async hidden(store = null) {
        return (
            await this.db.query(
                'SELECT store_id,entity_type,entity_id FROM checklist_store_hidden' +
                    (store != null ? ' WHERE store_id=?' : ''),
                store != null ? [store] : []
            )
        )[0];
    }
    async tree(store = null, master = false) {
        const types = ['table', 'category', 'group', 'item'],
            data = {},
            hidden = await this.hidden(master ? null : store);
        for (const type of types) data[type] = await this.rows(type);
        function build(type, parent) {
            const index = types.indexOf(type),
                child = types[index + 1],
                column = specs[type][1],
                rows = data[type].filter(
                    (row) => !column || Number(row[column]) === Number(parent)
                );
            return rows.flatMap((row) => {
                const matches = hidden.filter(
                    (h) => h.entity_type === type && Number(h.entity_id) === Number(row.id)
                );
                if (!master && matches.length) return [];
                const node = { id: Number(row.id), name: row.name };
                if (master) node.hidden_stores = matches.map((h) => Number(h.store_id));
                if (child) {
                    const children = build(child, row.id),
                        raw = data[child].filter(
                            (c) => Number(c[specs[child][1]]) === Number(row.id)
                        );
                    if (!master && raw.length && !children.length) return [];
                    node[{ category: 'categories', group: 'groups', item: 'items' }[child]] =
                        children;
                }
                return [node];
            });
        }
        return build('table', null);
    }
    async find(type, id, lock = false) {
        const [table] = this.spec(type);
        const [[row]] = await this.db.query(
            `SELECT * FROM ${table} WHERE id=? AND is_active=1${lock ? ' FOR UPDATE' : ''}`,
            [id]
        );
        if (!row) throw new BusinessError('Checklist tidak ditemukan atau sudah tidak aktif.');
        return row;
    }
    async save(type, id, name, parent = null) {
        const [table, column, parentType] = this.spec(type);
        if (id) {
            await this.find(type, id, true);
            await this.db.query(`UPDATE ${table} SET name=? WHERE id=?`, [name, id]);
            return id;
        }
        if (column) await this.find(parentType, parent, true);
        else await this.db.query('SELECT id FROM checklist_tables ORDER BY id FOR UPDATE');
        const [[sort]] = await this.db.query(
            `SELECT COALESCE(MAX(sort_order),0)+1 AS next_order FROM ${table}${column ? ' WHERE ' + column + '=?' : ''}`,
            column ? [parent] : []
        );
        const [result] = await this.db.query(
            `INSERT INTO ${table}(name,sort_order${column ? ',' + column : ''}) VALUES(?,?${column ? ',?' : ''})`,
            column ? [name, sort.next_order, parent] : [name, sort.next_order]
        );
        return result.insertId;
    }
    async remove(type, id) {
        const [table] = this.spec(type);
        await this.find(type, id, true);
        await this.db.query(`UPDATE ${table} SET is_active=0 WHERE id=?`, [id]);
    }
    async visibility(type, id, stores) {
        await this.find(type, id, true);
        await this.db.query(
            'DELETE FROM checklist_store_hidden WHERE entity_type=? AND entity_id=?',
            [type, id]
        );
        for (const store of stores)
            await this.db.query(
                'INSERT INTO checklist_store_hidden(store_id,entity_type,entity_id) VALUES(?,?,?)',
                [store, type, id]
            );
    }
}
module.exports = Checklist;
