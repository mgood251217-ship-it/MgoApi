const express = require('express');
const asyncRouter = require('./asyncRouter');
const bindParams = require('./bindParams');

const { protect } = require('../middleware/ApiAuthMiddleware');
const meterController = require('../controllers/MeterController');

const router = asyncRouter(express.Router());
router.get('/meters/pakaian', protect, meterController.getPakaian);
router.get('/meters/components', protect, meterController.getComponents);
router.get('/meters/pelengkap', protect, meterController.getPelengkap);
router.get('/meters/finishings/pakaian', protect, meterController.getFinishingPakaian);
router.get('/meters/outdoor', protect, meterController.getOutdoor);
router.get('/meters/indoor', protect, meterController.getIndoor);
router.get('/meters/jersey', protect, meterController.getJersey);
router.get('/meters/akrilik', protect, meterController.getAkrilik);
router.get('/meters/laser', protect, meterController.getLaser);
router.get('/meters/sublim', protect, meterController.getSublim);
router.get('/meters/merchandise-akrilik', protect, meterController.getMercendiseAkrilik);
router.get('/meters/dtf', protect, meterController.getDtf);
router.get('/meters/cetakan', protect, meterController.getCetakan);
router.get('/meters/bahan-sublim', protect, meterController.getBahanSublim);
router.get('/meters/finishings/jersey', protect, meterController.getFinishingJersey);
module.exports = router;
