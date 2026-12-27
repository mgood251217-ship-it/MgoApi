const pool = require('../../config/db');
const BusinessError = require('../../utils/BusinessError');

const Tutorial = {
    async all() {
        return (await pool.query('SELECT * FROM tutorials ORDER BY created_at DESC,id DESC'))[0];
    },

    async find(id, lock = false) {
        const [[row]] = await pool.query(
            'SELECT * FROM tutorials WHERE id=?' + (lock ? ' FOR UPDATE' : ''),
            [id]
        );
        if (!row) throw new BusinessError('Tutorial tidak ditemukan.');
        return row;
    },

    async save(id, data) {
        const fields = ['title', 'category', 'content', 'video_filename', 'thumbnail_filename'];
        if (id) {
            await pool.query(
                'UPDATE tutorials SET ' +
                    fields.map((f) => f + '=?').join(',') +
                    ',updated_at=NOW() WHERE id=?',
                [...fields.map((f) => data[f]), id]
            );
            return id;
        }
        const [r] = await pool.query(
            'INSERT INTO tutorials(' + fields.join(',') + ',updated_at) VALUES(?,?,?,?,?,NOW())',
            fields.map((f) => data[f])
        );
        return r.insertId;
    },

    async delete(id) {
        await pool.query('DELETE FROM tutorials WHERE id=?', [id]);
    },
};

module.exports = Tutorial;
