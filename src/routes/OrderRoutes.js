const express = require('express');
const asyncRouter = require('./asyncRouter');
const bindParams = require('./bindParams');

const multer = require('multer');
const { protect } = require('../middleware/ApiAuthMiddleware');
const orderController = require('../controllers/OrderController');

const upload = multer();

const router = asyncRouter(express.Router());
router.get('/orders', protect, orderController.index);
router.post('/orders', protect, upload.none(), orderController.create);
router.put(
    '/orders/:id',
    protect,
    upload.none(),
    bindParams({ 'body': { 'id': 'order_id' } }),
    orderController.update
);
router.get('/orders/history/names', protect, orderController.getHistoryNameAndNomor);
router.post('/orders/update-trigger', protect, upload.none(), orderController.triggerOrderUpdate);
router.get(
    '/orders/:id',
    protect,
    bindParams({ 'query': { 'id': 'order_id' } }),
    orderController.orderDetail
);
router.post('/order-prices', protect, upload.none(), orderController.fullPrice);
router.post(
    '/orders/:id/items',
    protect,
    upload.none(),
    bindParams({ 'body': { 'id': 'order_id' } }),
    orderController.createItem
);
router.put(
    '/order-items/:id',
    protect,
    upload.none(),
    bindParams({ 'body': { 'id': 'order_item_id' } }),
    orderController.updateItem
);
router.delete(
    '/order-items/:id',
    protect,
    upload.none(),
    bindParams({ 'body': { 'id': 'order_item_id' } }),
    orderController.deleteItem
);
router.delete(
    '/orders/:id/discount',
    protect,
    upload.none(),
    bindParams({ 'body': { 'id': 'order_id' } }),
    orderController.deleteDiscount
);
router.put(
    '/orders/:id/maklun',
    protect,
    upload.none(),
    bindParams({ 'body': { 'id': 'order_id' } }),
    orderController.updateMaklun
);
router.put(
    '/order-items/:id/maklun-process',
    protect,
    upload.none(),
    bindParams({ 'body': { 'id': 'order_item_id' } }),
    orderController.updateMaklunProcess
);
router.put('/orders/project', protect, upload.none(), orderController.updateProject);
router.put(
    '/orders/:id/customer-note',
    protect,
    upload.none(),
    bindParams({ 'body': { 'id': 'order_id' } }),
    orderController.createNote
);
router.put(
    '/orders/:id/detail-note',
    protect,
    upload.none(),
    bindParams({ 'body': { 'id': 'order_id' } }),
    orderController.createNoteDetail
);
module.exports = router;
