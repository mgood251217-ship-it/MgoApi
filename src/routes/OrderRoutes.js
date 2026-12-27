const express = require('express');
const asyncRouter = require('./asyncRouter');
const bindParams = require('./bindParams');

const multer = require('multer');
const { protect } = require('../middleware/ApiAuthMiddleware');
const orderController = require('../controllers/OrderController');

const upload = multer();
const legacyActions = {
    update_item: {
        method: 'POST',
        middlewares: [protect, upload.none()],
        handler: orderController.updateItem,
    },
    delete_order_discount: {
        method: 'POST',
        middlewares: [protect, upload.none()],
        handler: orderController.deleteDiscount,
    },
    update_maklun_process: {
        method: 'POST',
        middlewares: [protect, upload.none()],
        handler: orderController.updateMaklunProcess,
    },
    get_orders: {
        method: 'GET',
        middlewares: [protect],
        handler: orderController.index,
    },
    create_order: {
        method: 'POST',
        middlewares: [protect, upload.none()],
        handler: orderController.create,
    },
    update_order: {
        method: 'POST',
        middlewares: [protect, upload.none()],
        handler: orderController.update,
    },
    history_name_and_nomor: {
        method: 'GET',
        middlewares: [protect],
        handler: orderController.getHistoryNameAndNomor,
    },
    trigger_order_update: {
        method: 'POST',
        middlewares: [protect, upload.none()],
        handler: orderController.triggerOrderUpdate,
    },
    order_detail: {
        method: 'GET',
        middlewares: [protect],
        handler: orderController.orderDetail,
    },
    item_price: {
        method: 'POST',
        middlewares: [protect, upload.none()],
        handler: orderController.fullPrice,
    },
    create_order_item: {
        method: 'POST',
        middlewares: [protect, upload.none()],
        handler: orderController.createItem,
    },
    delete_order_item: {
        method: 'POST',
        middlewares: [protect, upload.none()],
        handler: orderController.deleteItem,
    },
    full_price_item: {
        method: 'POST',
        middlewares: [protect, upload.none()],
        handler: orderController.fullPrice,
    },
    update_maklun: {
        method: 'POST',
        middlewares: [protect, upload.none()],
        handler: orderController.updateMaklun,
    },
    update_project: {
        method: 'POST',
        middlewares: [protect, upload.none()],
        handler: orderController.updateProject,
    },
    update_customer_note: {
        method: 'POST',
        middlewares: [protect, upload.none()],
        handler: orderController.createNote,
    },
    update_detail_note: {
        method: 'POST',
        middlewares: [protect, upload.none()],
        handler: orderController.createNoteDetail,
    },
};

const router = asyncRouter(express.Router());
router.get('/orders', ...legacyActions.get_orders.middlewares, legacyActions.get_orders.handler);
router.post(
    '/orders',
    ...legacyActions.create_order.middlewares,
    legacyActions.create_order.handler
);
router.put(
    '/orders/:id',
    ...legacyActions.update_order.middlewares,
    bindParams({ 'body': { 'id': 'order_id' } }),
    legacyActions.update_order.handler
);
router.get(
    '/orders/history/names',
    ...legacyActions.history_name_and_nomor.middlewares,
    legacyActions.history_name_and_nomor.handler
);
router.post(
    '/orders/update-trigger',
    ...legacyActions.trigger_order_update.middlewares,
    legacyActions.trigger_order_update.handler
);
router.get(
    '/orders/:id',
    ...legacyActions.order_detail.middlewares,
    bindParams({ 'query': { 'id': 'order_id' } }),
    legacyActions.order_detail.handler
);
router.post(
    '/order-prices',
    ...legacyActions.item_price.middlewares,
    legacyActions.item_price.handler
);
router.post(
    '/orders/:id/items',
    ...legacyActions.create_order_item.middlewares,
    bindParams({ 'body': { 'id': 'order_id' } }),
    legacyActions.create_order_item.handler
);
router.put(
    '/order-items/:id',
    ...legacyActions.update_item.middlewares,
    bindParams({ 'body': { 'id': 'order_item_id' } }),
    legacyActions.update_item.handler
);
router.delete(
    '/order-items/:id',
    ...legacyActions.delete_order_item.middlewares,
    bindParams({ 'body': { 'id': 'order_item_id' } }),
    legacyActions.delete_order_item.handler
);
router.delete(
    '/orders/:id/discount',
    ...legacyActions.delete_order_discount.middlewares,
    bindParams({ 'body': { 'id': 'order_id' } }),
    legacyActions.delete_order_discount.handler
);
router.put(
    '/orders/:id/maklun',
    ...legacyActions.update_maklun.middlewares,
    bindParams({ 'body': { 'id': 'order_id' } }),
    legacyActions.update_maklun.handler
);
router.put(
    '/order-items/:id/maklun-process',
    ...legacyActions.update_maklun_process.middlewares,
    bindParams({ 'body': { 'id': 'order_item_id' } }),
    legacyActions.update_maklun_process.handler
);
router.put(
    '/orders/project',
    ...legacyActions.update_project.middlewares,
    legacyActions.update_project.handler
);
router.put(
    '/orders/:id/customer-note',
    ...legacyActions.update_customer_note.middlewares,
    bindParams({ 'body': { 'id': 'order_id' } }),
    legacyActions.update_customer_note.handler
);
router.put(
    '/orders/:id/detail-note',
    ...legacyActions.update_detail_note.middlewares,
    bindParams({ 'body': { 'id': 'order_id' } }),
    legacyActions.update_detail_note.handler
);
router.legacyActions = legacyActions;
module.exports = router;
