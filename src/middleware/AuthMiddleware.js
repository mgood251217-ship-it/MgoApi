const { protect } = require('./ApiAuthMiddleware');
const { error } = require('../utils/response');

function isAdminOrManager(req, res, next) {
    const role = (req.user?.role || '').toUpperCase();

    if (role !== 'ADMIN' && role !== 'MANAGER') {
        return error(res, 'Unauthorized', 403);
    }

    next();
}

module.exports = { protect, isAdminOrManager };
