const transaction = require('../../utils/centerTransaction');
const ProductHistory = require('../../models/center/ProductHistory');
const Input = require('../../requests/center/CatalogRequest');
const asyncHandler = require('../../middleware/asyncHandler');
const { success } = require('../../utils/response');
const index = asyncHandler(async (req, res) =>
    success(
        res,
        await transaction(
            (db) =>
                ProductHistory.listing(
                    Input.id(req.query.store_id || 0, 'Toko tidak valid.', 0),
                    Input.text(req.query.search),
                    Input.id(req.query.page || 1),
                    db
                ),
            true
        )
    )
);
module.exports = { index };
