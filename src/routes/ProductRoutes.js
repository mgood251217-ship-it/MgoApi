const express = require('express');
const asyncRouter = require('./asyncRouter');
const bindParams = require('./bindParams');

const multer = require('multer');
const { isAdminOrManager } = require('../middleware/AuthMiddleware');
const { protect } = require('../middleware/ApiAuthMiddleware');
const ProductController = require('../controllers/ProductController');

const upload = multer();

const router = asyncRouter(express.Router());
router.get('/products/search', protect, ProductController.searchOrderProducts);
router.get('/products/finishing-prices', protect, ProductController.getProductFinishingPrices);
router.get('/products/laser-conversions', protect, ProductController.getProductLaserConversions);
router.get('/products/variants', protect, ProductController.getProductVariants);
router.get('/products/bundles', protect, ProductController.getProductBundles);
router.get('/products/by-category', protect, ProductController.getProductByCategory);
router.get('/products/page', protect, ProductController.getProductByPagination);
router.get(
    '/products/:id',
    protect,
    bindParams({ 'query': { 'id': 'product_id' } }),
    ProductController.getProductById
);
router.post('/products', protect, isAdminOrManager, upload.none(), ProductController.createProduct);
router.put(
    '/products/:id',
    protect,
    isAdminOrManager,
    upload.none(),
    bindParams({ 'body': { 'id': 'product_id' } }),
    ProductController.updateProduct
);
router.delete(
    '/products/:id',
    protect,
    isAdminOrManager,
    upload.none(),
    bindParams({ 'body': { 'id': 'product_id' } }),
    ProductController.deleteProduct
);
router.put(
    '/products/:id/stock',
    protect,
    upload.none(),
    bindParams({ 'body': { 'id': 'product_id' } }),
    ProductController.updateStock
);
router.get('/finishings', protect, ProductController.getFinishing);
router.get('/finishings/by-category', protect, ProductController.getFinishingByCategory);
router.post(
    '/finishings',
    protect,
    isAdminOrManager,
    upload.none(),
    ProductController.createFinishing
);
router.put(
    '/finishings/:id',
    protect,
    isAdminOrManager,
    upload.none(),
    bindParams({ 'body': { 'id': 'finishing_id' } }),
    ProductController.updateFinishing
);
router.delete(
    '/finishings/:id',
    protect,
    isAdminOrManager,
    upload.none(),
    bindParams({ 'body': { 'id': 'finishing_id' } }),
    ProductController.deleteFinishing
);
router.put(
    '/finishings/:id/stock',
    protect,
    upload.none(),
    bindParams({ 'body': { 'id': 'finishing_id' } }),
    ProductController.updateStockFinishing
);
router.get('/categories', protect, ProductController.getCategory);
module.exports = router;
