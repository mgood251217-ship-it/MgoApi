const express = require('express');
const asyncRouter = require('./asyncRouter');
const bindParams = require('./bindParams');

const multer = require('multer');
const { isAdminOrManager } = require('../middleware/AuthMiddleware');
const { protect } = require('../middleware/ApiAuthMiddleware');
const ProductController = require('../controllers/ProductController');

const upload = multer();

const legacyActions = {
    search_order_products: {
        method: 'GET',
        middlewares: [protect],
        handler: ProductController.searchOrderProducts,
    },
    product_finishing_prices: {
        method: 'GET',
        middlewares: [protect],
        handler: ProductController.getProductFinishingPrices,
    },
    product_laser_conversions: {
        method: 'GET',
        middlewares: [protect],
        handler: ProductController.getProductLaserConversions,
    },
    product_variants: {
        method: 'GET',
        middlewares: [protect],
        handler: ProductController.getProductVariants,
    },
    product_bundles: {
        method: 'GET',
        middlewares: [protect],
        handler: ProductController.getProductBundles,
    },
    products_by_category: {
        method: 'GET',
        middlewares: [protect],
        handler: ProductController.getProductByCategory,
    },
    product_by_id: {
        method: 'GET',
        middlewares: [protect],
        handler: ProductController.getProductById,
    },
    create_product: {
        method: 'POST',
        middlewares: [protect, isAdminOrManager, upload.none()],
        handler: ProductController.createProduct,
    },
    update_product: {
        method: 'POST',
        middlewares: [protect, isAdminOrManager, upload.none()],
        handler: ProductController.updateProduct,
    },
    delete_product: {
        method: 'POST',
        middlewares: [protect, isAdminOrManager, upload.none()],
        handler: ProductController.deleteProduct,
    },
    update_stock_product: {
        method: 'POST',
        middlewares: [protect, upload.none()],
        handler: ProductController.updateStock,
    },
    pagination_products: {
        method: 'GET',
        middlewares: [protect],
        handler: ProductController.getProductByPagination,
    },

    finishings: { method: 'GET', middlewares: [protect], handler: ProductController.getFinishing },
    finishing_by_category: {
        method: 'GET',
        middlewares: [protect],
        handler: ProductController.getFinishingByCategory,
    },
    create_finishing: {
        method: 'POST',
        middlewares: [protect, isAdminOrManager, upload.none()],
        handler: ProductController.createFinishing,
    },
    update_finishing: {
        method: 'POST',
        middlewares: [protect, isAdminOrManager, upload.none()],
        handler: ProductController.updateFinishing,
    },
    delete_finishing: {
        method: 'POST',
        middlewares: [protect, isAdminOrManager, upload.none()],
        handler: ProductController.deleteFinishing,
    },
    update_stock_finishing: {
        method: 'POST',
        middlewares: [protect, upload.none()],
        handler: ProductController.updateStockFinishing,
    },

    categories: { method: 'GET', middlewares: [protect], handler: ProductController.getCategory },
};

const router = asyncRouter(express.Router());
router.get(
    '/products/search',
    ...legacyActions.search_order_products.middlewares,
    legacyActions.search_order_products.handler
);
router.get(
    '/products/finishing-prices',
    ...legacyActions.product_finishing_prices.middlewares,
    legacyActions.product_finishing_prices.handler
);
router.get(
    '/products/laser-conversions',
    ...legacyActions.product_laser_conversions.middlewares,
    legacyActions.product_laser_conversions.handler
);
router.get(
    '/products/variants',
    ...legacyActions.product_variants.middlewares,
    legacyActions.product_variants.handler
);
router.get(
    '/products/bundles',
    ...legacyActions.product_bundles.middlewares,
    legacyActions.product_bundles.handler
);
router.get(
    '/products/by-category',
    ...legacyActions.products_by_category.middlewares,
    legacyActions.products_by_category.handler
);
router.get(
    '/products/page',
    ...legacyActions.pagination_products.middlewares,
    legacyActions.pagination_products.handler
);
router.get(
    '/products/:id',
    ...legacyActions.product_by_id.middlewares,
    bindParams({ 'query': { 'id': 'product_id' } }),
    legacyActions.product_by_id.handler
);
router.post(
    '/products',
    ...legacyActions.create_product.middlewares,
    legacyActions.create_product.handler
);
router.put(
    '/products/:id',
    ...legacyActions.update_product.middlewares,
    bindParams({ 'body': { 'id': 'product_id' } }),
    legacyActions.update_product.handler
);
router.delete(
    '/products/:id',
    ...legacyActions.delete_product.middlewares,
    bindParams({ 'body': { 'id': 'product_id' } }),
    legacyActions.delete_product.handler
);
router.put(
    '/products/:id/stock',
    ...legacyActions.update_stock_product.middlewares,
    bindParams({ 'body': { 'id': 'product_id' } }),
    legacyActions.update_stock_product.handler
);
router.get(
    '/finishings',
    ...legacyActions.finishings.middlewares,
    legacyActions.finishings.handler
);
router.get(
    '/finishings/by-category',
    ...legacyActions.finishing_by_category.middlewares,
    legacyActions.finishing_by_category.handler
);
router.post(
    '/finishings',
    ...legacyActions.create_finishing.middlewares,
    legacyActions.create_finishing.handler
);
router.put(
    '/finishings/:id',
    ...legacyActions.update_finishing.middlewares,
    bindParams({ 'body': { 'id': 'finishing_id' } }),
    legacyActions.update_finishing.handler
);
router.delete(
    '/finishings/:id',
    ...legacyActions.delete_finishing.middlewares,
    bindParams({ 'body': { 'id': 'finishing_id' } }),
    legacyActions.delete_finishing.handler
);
router.put(
    '/finishings/:id/stock',
    ...legacyActions.update_stock_finishing.middlewares,
    bindParams({ 'body': { 'id': 'finishing_id' } }),
    legacyActions.update_stock_finishing.handler
);
router.get(
    '/categories',
    ...legacyActions.categories.middlewares,
    legacyActions.categories.handler
);
router.legacyActions = legacyActions;
module.exports = router;
