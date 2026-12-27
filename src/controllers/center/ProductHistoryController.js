const transaction = require('../../utils/centerTransaction');
const ProductHistory = require('../../models/center/ProductHistory');
const Input = require('../../requests/center/CatalogRequest');

const { success } = require('../../utils/response');

const ProductHistoryController = {
    async index(req, res) {
        return success(
            res,
            await transaction(
                (db) =>
                    ProductHistory.listing(
                        Input.id(req.query.store_id || 0, 'Toko tidak valid.', 0),
                        Input.text(req.query.search),
                        Input.id(req.query.page || 1)
                    ),
                true
            )
        );
    },
};

module.exports = ProductHistoryController;
