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
        if (status >= 500)
            console.error(
                `[api error] ${req.method} ${req.logPath || req.path} ${err.code || err.name}: ${err.message}`
            );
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
