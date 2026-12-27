const db = require('../../config/db');

const Dashboard = {
    async summary(access, connection = db) {
        const filter =
            access === 'ALL'
                ? ''
                : ' WHERE store_id IN (SELECT store_id FROM stores WHERE administrator=?)';
        const [[row]] = await connection.query(
            `SELECT (SELECT COUNT(*) FROM stores${filter}) AS totalCabang,
                (SELECT COUNT(*) FROM users${filter}${filter ? ' AND' : ' WHERE'} is_deleted=0) AS totalUsers,
                (SELECT COUNT(*) FROM orders${filter}) AS totalOrders,
                (SELECT COALESCE(SUM(nominal),0) FROM payment${filter}) AS totalTransaksi`,
            filter ? Array(4).fill(access || null) : []
        );
        return row;
    },

    async locations(access, connection = db) {
        const filter =
            access === 'ALL'
                ? ''
                : ' WHERE store_id IN (SELECT store_id FROM stores WHERE administrator=?)';
        return (
            await connection.query(
                'SELECT store_id,name,latitude,longitude FROM locations' + filter,
                filter ? [access || null] : []
            )
        )[0];
    },
};

module.exports = Dashboard;
