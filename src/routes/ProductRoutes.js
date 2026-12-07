const multer = require('multer');
const { isAdminOrManager } = require('../middleware/AuthMiddleware');
const { protect } = require('../middleware/ApiAuthMiddleware');
const productController = require('../controllers/ProductController');

const upload = multer();

module.exports = {
    search_order_products: {
        method: 'GET',
        middlewares: [protect],
        handler: productController.searchOrderProducts,
    },
    product_finishing_prices: {
        method: 'GET',
        middlewares: [protect],
        handler: productController.getProductFinishingPrices,
    },
    product_laser_conversions: {
        method: 'GET',
        middlewares: [protect],
        handler: productController.getProductLaserConversions,
    },
    product_variants: {
        method: 'GET',
        middlewares: [protect],
        handler: productController.getProductVariants,
    },
    product_bundles: {
        method: 'GET',
        middlewares: [protect],
        handler: productController.getProductBundles,
    },
    products: { method: 'GET', middlewares: [protect], handler: productController.index },
    products_by_category: {
        method: 'GET',
        middlewares: [protect],
        handler: productController.getProductByCategory,
    },
    create_product: {
        method: 'POST',
        middlewares: [protect, isAdminOrManager, upload.none()],
        handler: productController.createProduct,
    },
    update_product: {
        method: 'POST',
        middlewares: [protect, isAdminOrManager, upload.none()],
        handler: productController.updateProduct,
    },
    delete_product: {
        method: 'POST',
        middlewares: [protect, isAdminOrManager, upload.none()],
        handler: productController.deleteProduct,
    },
    update_stock_product: {
        method: 'POST',
        middlewares: [protect, upload.none()],
        handler: productController.updateStock,
    },
    pagination_products: {
        method: 'GET',
        middlewares: [protect],
        handler: productController.getProductByPagination,
    },

    finishings: { method: 'GET', middlewares: [protect], handler: productController.getFinishing },
    finishing_by_category: {
        method: 'GET',
        middlewares: [protect],
        handler: productController.getFinishingByCategory,
    },
    create_finishing: {
        method: 'POST',
        middlewares: [protect, isAdminOrManager, upload.none()],
        handler: productController.createFinishing,
    },
    update_finishing: {
        method: 'POST',
        middlewares: [protect, isAdminOrManager, upload.none()],
        handler: productController.updateFinishing,
    },
    delete_finishing: {
        method: 'POST',
        middlewares: [protect, isAdminOrManager, upload.none()],
        handler: productController.deleteFinishing,
    },
    update_stock_finishing: {
        method: 'POST',
        middlewares: [protect, upload.none()],
        handler: productController.updateStockFinishing,
    },

    categories: { method: 'GET', middlewares: [protect], handler: productController.getCategory },
};
