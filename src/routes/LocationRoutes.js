const express = require('express');
const asyncRouter = require('./asyncRouter');
const bindParams = require('./bindParams');

const multer = require('multer');
const { protect } = require('../middleware/ApiAuthMiddleware');
const { isAdminOrManager } = require('../middleware/AuthMiddleware');
const locationController = require('../controllers/LocationController');

const upload = multer();

const legacyActions = {
    locations: { method: 'GET', middlewares: [protect], handler: locationController.index },
    set_location: {
        method: 'POST',
        middlewares: [protect, isAdminOrManager, upload.none()],
        handler: locationController.setLocation,
    },
};

const router = asyncRouter(express.Router());
router.get('/locations', ...legacyActions.locations.middlewares, legacyActions.locations.handler);
router.put(
    '/locations',
    ...legacyActions.set_location.middlewares,
    legacyActions.set_location.handler
);
router.legacyActions = legacyActions;
module.exports = router;
