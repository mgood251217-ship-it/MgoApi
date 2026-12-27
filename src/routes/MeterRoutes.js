const express = require('express');
const asyncRouter = require('./asyncRouter');
const bindParams = require('./bindParams');

const { protect } = require('../middleware/ApiAuthMiddleware');
const meterController = require('../controllers/MeterController');

const legacyActions = {
    meter_pakaian: {
        method: 'GET',
        middlewares: [protect],
        handler: meterController.getPakaian,
    },
    meter_components: {
        method: 'GET',
        middlewares: [protect],
        handler: meterController.getComponents,
    },
    meter_pelengkap: {
        method: 'GET',
        middlewares: [protect],
        handler: meterController.getPelengkap,
    },
    meter_finishing_pakaian: {
        method: 'GET',
        middlewares: [protect],
        handler: meterController.getFinishingPakaian,
    },
    meter_outdoor: {
        method: 'GET',
        middlewares: [protect],
        handler: meterController.getOutdoor,
    },
    meter_indoor: {
        method: 'GET',
        middlewares: [protect],
        handler: meterController.getIndoor,
    },
    meter_jersey: {
        method: 'GET',
        middlewares: [protect],
        handler: meterController.getJersey,
    },
    meter_akrilik: {
        method: 'GET',
        middlewares: [protect],
        handler: meterController.getAkrilik,
    },
    meter_laser: {
        method: 'GET',
        middlewares: [protect],
        handler: meterController.getLaser,
    },
    meter_sublim: {
        method: 'GET',
        middlewares: [protect],
        handler: meterController.getSublim,
    },
    meter_mercendise_akrilik: {
        method: 'GET',
        middlewares: [protect],
        handler: meterController.getMercendiseAkrilik,
    },
    meter_dtf: {
        method: 'GET',
        middlewares: [protect],
        handler: meterController.getDtf,
    },
    meter_cetakan: {
        method: 'GET',
        middlewares: [protect],
        handler: meterController.getCetakan,
    },
    meter_bahan_sublim: {
        method: 'GET',
        middlewares: [protect],
        handler: meterController.getBahanSublim,
    },
    meter_finishing_jersey: {
        method: 'GET',
        middlewares: [protect],
        handler: meterController.getFinishingJersey,
    },
};

const router = asyncRouter(express.Router());
router.get(
    '/meters/pakaian',
    ...legacyActions.meter_pakaian.middlewares,
    legacyActions.meter_pakaian.handler
);
router.get(
    '/meters/components',
    ...legacyActions.meter_components.middlewares,
    legacyActions.meter_components.handler
);
router.get(
    '/meters/pelengkap',
    ...legacyActions.meter_pelengkap.middlewares,
    legacyActions.meter_pelengkap.handler
);
router.get(
    '/meters/finishings/pakaian',
    ...legacyActions.meter_finishing_pakaian.middlewares,
    legacyActions.meter_finishing_pakaian.handler
);
router.get(
    '/meters/outdoor',
    ...legacyActions.meter_outdoor.middlewares,
    legacyActions.meter_outdoor.handler
);
router.get(
    '/meters/indoor',
    ...legacyActions.meter_indoor.middlewares,
    legacyActions.meter_indoor.handler
);
router.get(
    '/meters/jersey',
    ...legacyActions.meter_jersey.middlewares,
    legacyActions.meter_jersey.handler
);
router.get(
    '/meters/akrilik',
    ...legacyActions.meter_akrilik.middlewares,
    legacyActions.meter_akrilik.handler
);
router.get(
    '/meters/laser',
    ...legacyActions.meter_laser.middlewares,
    legacyActions.meter_laser.handler
);
router.get(
    '/meters/sublim',
    ...legacyActions.meter_sublim.middlewares,
    legacyActions.meter_sublim.handler
);
router.get(
    '/meters/merchandise-akrilik',
    ...legacyActions.meter_mercendise_akrilik.middlewares,
    legacyActions.meter_mercendise_akrilik.handler
);
router.get('/meters/dtf', ...legacyActions.meter_dtf.middlewares, legacyActions.meter_dtf.handler);
router.get(
    '/meters/cetakan',
    ...legacyActions.meter_cetakan.middlewares,
    legacyActions.meter_cetakan.handler
);
router.get(
    '/meters/bahan-sublim',
    ...legacyActions.meter_bahan_sublim.middlewares,
    legacyActions.meter_bahan_sublim.handler
);
router.get(
    '/meters/finishings/jersey',
    ...legacyActions.meter_finishing_jersey.middlewares,
    legacyActions.meter_finishing_jersey.handler
);
router.legacyActions = legacyActions;
module.exports = router;
