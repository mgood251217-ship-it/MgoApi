const express = require('express');
const asyncRouter = require('./asyncRouter');
const bindParams = require('./bindParams');

const { protect } = require('../middleware/ApiAuthMiddleware');
const datasetController = require('../controllers/DatasetController');

const router = asyncRouter(express.Router());
router.get('/dataset/update', protect, datasetController.checkUpdateDataset);
module.exports = router;
