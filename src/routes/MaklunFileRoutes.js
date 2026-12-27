const express = require('express');
const asyncRouter = require('./asyncRouter');
const bindParams = require('./bindParams');

const { protect } = require('../middleware/ApiAuthMiddleware');
const files = require('../controllers/MaklunFileController');
const legacyActions = Object.fromEntries(
    Object.entries({
        maklun_files: ['GET', 'list'],
        maklun_file_start: ['POST', 'start'],
        maklun_file_progress: ['POST', 'progress'],
        maklun_file_complete: ['POST', 'complete'],
        maklun_file_delete: ['POST', 'remove'],
        maklun_file_download: ['GET', 'download'],
    }).map(([action, [method, key]]) => [
        action,
        { method, middlewares: [protect], handler: files[key] },
    ])
);

const router = asyncRouter(express.Router());
router.get(
    '/maklun/files',
    ...legacyActions.maklun_files.middlewares,
    legacyActions.maklun_files.handler
);
router.post(
    '/maklun/files',
    ...legacyActions.maklun_file_start.middlewares,
    legacyActions.maklun_file_start.handler
);
router.put(
    '/maklun/files/progress',
    ...legacyActions.maklun_file_progress.middlewares,
    legacyActions.maklun_file_progress.handler
);
router.put(
    '/maklun/files/complete',
    ...legacyActions.maklun_file_complete.middlewares,
    legacyActions.maklun_file_complete.handler
);
router.delete(
    '/maklun/files/:id',
    ...legacyActions.maklun_file_delete.middlewares,
    bindParams({ 'body': { 'id': 'id' } }),
    legacyActions.maklun_file_delete.handler
);
router.get(
    '/maklun/files/download',
    ...legacyActions.maklun_file_download.middlewares,
    legacyActions.maklun_file_download.handler
);
router.legacyActions = legacyActions;
module.exports = router;
