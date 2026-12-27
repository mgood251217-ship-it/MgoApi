const db = require('../../config/db');

const LoginActivity = {
    async stores(connection = db) {
        return (
            await connection.query(
                'SELECT store_id,name,branch FROM stores ORDER BY name,branch,store_id'
            )
        )[0];
    },

    filter(input) {
        const where = ['l.date>=?', 'l.date<?'],
            params = [input.from, input.until];
        if (input.store) {
            where.push('l.store_id=?');
            params.push(input.store);
        }
        if (input.source) {
            where.push('l.source=?');
            params.push(input.source);
        }
        return { sql: ' WHERE ' + where.join(' AND '), params };
    },

    async count(input, connection = db) {
        const { sql, params } = LoginActivity.filter(input);
        return Number(
            (
                await connection.query(
                    'SELECT COUNT(*) AS total FROM login_activity l' + sql,
                    params
                )
            )[0][0].total
        );
    },

    async rows(input, limit, offset, connection = db) {
        const { sql, params } = LoginActivity.filter(input);
        return (
            await connection.query(
                'SELECT l.user_id,l.store_id,l.date,l.address,l.source,l.administrator_id,u.name AS user_name,u.username,s.name AS store_name,s.branch,a.name AS administrator_name FROM login_activity l LEFT JOIN users u ON u.user_id=l.user_id LEFT JOIN stores s ON s.store_id=l.store_id LEFT JOIN administrator a ON a.administrator_id=l.administrator_id' +
                    sql +
                    ' ORDER BY l.date DESC,l.user_id DESC LIMIT ? OFFSET ?',
                [...params, limit, offset]
            )
        )[0];
    },
};

module.exports = LoginActivity;
