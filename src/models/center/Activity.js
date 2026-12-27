const pool = require('../../config/db');
const Schema = require('../Schema');
const { dateTime } = require('../../utils/orderValues');

const schemas = new WeakMap();

const Activity = {
    schemaFor() {
        if (!schemas.has(pool)) schemas.set(pool, Schema);
        return schemas.get(pool);
    },

    changes(before, after) {
        return Object.fromEntries(
            Object.entries(after)
                .filter(([key, value]) =>
                    ['nominal', 'expenditure_category_id'].includes(key)
                        ? Number(before[key]) !== Number(value)
                        : String(before[key] ?? '') !== String(value ?? '')
                )
                .map(([key, value]) => [key, { before: before[key] ?? null, after: value }])
        );
    },

    async record(
        store,
        code,
        data,
        information,
        order,
        administrator,
        db = pool,
        schema = Activity.schemaFor()
    ) {
        if (
            !(await schema.has('activity_types')) ||
            !(await schema.has('activity', 'activity_type_id', 'data'))
        )
            throw Error('Skema aktivitas belum siap.');
        const [[type]] = await db.query('SELECT id FROM activity_types WHERE code=?', [code]);
        if (!type) throw Error('Jenis aktivitas belum tersedia.');
        const payload = { ...data };
        delete payload.customer_name;
        delete payload.nomorator;
        const fields = [
            'store_id',
            'information',
            'date',
            'order_id',
            'administrator_id',
            'activity_type_id',
            'data',
        ];
        const values = [
            store,
            information,
            dateTime(),
            order,
            administrator,
            type.id,
            JSON.stringify(payload),
        ];
        for (const field of ['title', 'message'])
            if (await schema.has('activity', field)) {
                fields.push(field);
                values.push('');
            }
        await db.query(
            `INSERT INTO activity(${fields.join(',')}) VALUES(${fields.map(() => '?').join(',')})`,
            values
        );
    },
};

module.exports = Activity;
