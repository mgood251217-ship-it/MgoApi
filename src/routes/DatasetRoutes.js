const express = require('express');
const asyncRouter = require('./asyncRouter');
const bindParams = require('./bindParams');

const { protect } = require('../middleware/ApiAuthMiddleware');
const datasetController = require('../controllers/DatasetController');

const legacyActions = {
    check_update_dataset: {
        method: 'GET',
        middlewares: [protect],
        handler: datasetController.checkUpdateDataset,
    },
};

const router = asyncRouter(express.Router());
router.get(
    '/dataset/update',
    ...legacyActions.check_update_dataset.middlewares,
    legacyActions.check_update_dataset.handler
);
router.legacyActions = legacyActions;
module.exports = router;
