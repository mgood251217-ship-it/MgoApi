const { dateTime } = require('../utils/orderValues');

const range = (req) => [
    (req.query.start_date ?? dateTime().slice(0, 10)) + ' 00:00:00',
    (req.query.end_date ?? dateTime().slice(0, 10)) + ' 23:59:59',
];

module.exports = { range };
