const { dateTime } = require('../utils/orderValues');
const todayDate = () => dateTime().slice(0, 10);

function dateRange(req) {
    return {
        startDate: (req.query.start_date ?? todayDate()) + ' 00:00:00',
        endDate: (req.query.end_date ?? todayDate()) + ' 23:59:59',
        search: req.query.search ?? '',
    };
}
module.exports = { dateRange };
