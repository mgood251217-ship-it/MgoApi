const multer = require('multer');
const { isAdminOrManager } = require('../middleware/AuthMiddleware');
const { protect } = require('../middleware/ApiAuthMiddleware');
const ProductController = require('../controllers/ProductController');

const upload = multer();

module.exports = {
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
