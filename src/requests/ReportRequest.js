const { dateTime } = require('../utils/orderValues');
const { validateDateRange } = require('../utils/dateRange');
const todayDate = () => dateTime().slice(0, 10);

function dateRange(req) {
    const today = todayDate(),
        start = String(req.query.start_date ?? '').trim() || today,
        end = String(req.query.end_date ?? '').trim() || today;
    validateDateRange(start, end);
    return {
        startDate: start + ' 00:00:00',
        endDate: end + ' 23:59:59',
        search: req.query.search ?? '',
    };
}
module.exports = { dateRange };
