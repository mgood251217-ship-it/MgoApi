const { error } = require('../utils/response');
const multer = require('multer');
const production = process.env.NODE_ENV === 'production';

const parserMessages = {
    'entity.parse.failed': 'Format JSON tidak valid.',
    'entity.too.large': 'Ukuran data permintaan terlalu besar.',
    'encoding.unsupported': 'Encoding permintaan tidak didukung.',
    'charset.unsupported': 'Encoding permintaan tidak didukung.',
    'request.aborted': 'Permintaan terputus sebelum selesai.',
    'request.size.invalid': 'Ukuran data permintaan tidak valid.',
};

module.exports = (err, req, res, next) => {
    if (res.headersSent) return next(err);
    const suppliedStatus = err.statusCode ?? err.status;
    const status =
        Number.isInteger(suppliedStatus) && suppliedStatus >= 400 && suppliedStatus <= 599
            ? suppliedStatus
            : err.business || err instanceof multer.MulterError
              ? 400
              : 500;
    if (production) {
        if (status >= 500) {
            const action = req.query?.action;
            const requestPath =
                req.logPath ||
                (typeof action === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(action)
                    ? `${req.path}?action=${action}`
                    : req.path);
            const stack =
                typeof err.stack === 'string'
                    ? err.stack.split('\n').slice(1, 5).join(' | ')
                    : '';
            console.error(
                `[api error] ${req.method} ${requestPath} ${err.code || err.name}: ${err.message}${stack ? ` | ${stack}` : ''}`
            );
        }
    } else {
        console.error(err);
    }
    const message = err.business
        ? err.message
        : err instanceof multer.MulterError
          ? 'Data unggahan tidak valid.'
          : parserMessages[err.type] ||
            (status < 500
                ? 'Permintaan tidak valid.'
                : 'Terjadi kesalahan sistem. Silakan coba lagi.');
    return error(res, message, status);
};
