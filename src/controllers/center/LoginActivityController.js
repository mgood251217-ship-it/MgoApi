const LoginActivity = require('../../models/center/LoginActivity');
const Request = require('../../requests/center/LoginActivityRequest');
const transaction = require('../../utils/centerTransaction');

const BusinessError = require('../../utils/BusinessError');
const { success } = require('../../utils/response');

const LoginActivityController = {
    async index(req, res) {
        const input = Request.validate(req.query);
        const data = await transaction(async (db) => {
            const stores = await LoginActivity.stores();
            if (input.store && !stores.some((row) => Number(row.store_id) === input.store))
                throw new BusinessError('Toko tidak ditemukan.');
            const total = await LoginActivity.count(input),
                limit = 50,
                totalPages = Math.max(1, Math.ceil(total / limit)),
                page = Math.min(input.page, totalPages);
            return {
                stores,
                store: input.store,
                source: input.source,
                start: input.start,
                end: input.end,
                page,
                limit,
                total,
                totalPages,
                rows: await LoginActivity.rows(input, limit, (page - 1) * limit),
            };
        }, true);
        return success(res, data);
    },
};

module.exports = LoginActivityController;
