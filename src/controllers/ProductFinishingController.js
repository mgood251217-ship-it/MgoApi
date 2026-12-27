const ProductFinishing = require('../models/ProductFinishing');

const ProductFinishingController = {
    create(db, schema) {
        const controller = Object.create(ProductFinishingController);
        Object.assign(controller, { db, schema, model: ProductFinishing });
        return controller;
    },

    async getByProduct(store, product, item = 0) {
        const rows = await this.model.getByProduct(store, product, this.schema);
        const previous = await this.model.previousIds(store, product, item);
        return rows.concat(
            await this.model.finishingsByIds(
                store,
                previous.filter((id) => !rows.some((row) => Number(row.finishing_id) === id))
            )
        );
    },

    async validate(store, product, value, item = 0) {
        const ids = require('./ProductLaserConversionController').finishingIds(value),
            BusinessError = require('../utils/BusinessError');
        if ((await this.model.finishingsByIds(store, ids)).length !== ids.length)
            throw new BusinessError(
                'Ada finishing yang sudah dihapus atau tidak tersedia. Muat ulang data produk.'
            );
        if (!(await this.schema.has('products', 'finishing_ids'))) return;
        const allowed = (await this.getByProduct(store, product, item)).map((row) =>
            Number(row.finishing_id)
        );
        if (ids.some((id) => !allowed.includes(id)))
            throw new BusinessError(
                'Finishing tidak tersedia untuk produk ini. Lepas finishing tersebut atau perbarui aplikasi.'
            );
    },
};

module.exports = ProductFinishingController;
