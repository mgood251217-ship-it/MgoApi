const { dateTime } = require('../utils/orderValues');
const { validateDateRange } = require('../utils/dateRange');

const range = (req) => {
    const today = dateTime().slice(0, 10),
        start = String(req.query.start_date ?? '').trim() || today,
        end = String(req.query.end_date ?? '').trim() || today;
    validateDateRange(start, end);
    return [start + ' 00:00:00', end + ' 23:59:59'];
};

module.exports = { range };
