const Model = require('../../models/center/LoginActivity');
const Request = require('../../requests/center/LoginActivityRequest');
const transaction = require('../../utils/centerTransaction');
const asyncHandler = require('../../middleware/asyncHandler');
const BusinessError = require('../../utils/BusinessError');
const { success } = require('../../utils/response');

const index = asyncHandler(async (req, res) => {
    const input = Request.validate(req.query);
    const data = await transaction(async (db) => {
        const model = new Model(db),
            stores = await model.stores();
        if (input.store && !stores.some((row) => Number(row.store_id) === input.store))
            throw new BusinessError('Toko tidak ditemukan.');
        const total = await model.count(input),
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
            rows: await model.rows(input, limit, (page - 1) * limit),
        };
    }, true);
    return success(res, data);
});
module.exports = { index };
