const { protect } = require('../middleware/ApiAuthMiddleware');
const files = require('../controllers/MaklunFileController');
module.exports = Object.fromEntries(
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
