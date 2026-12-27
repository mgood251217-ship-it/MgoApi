const express = require('express');
const multer = require('multer');
const limiter = require('../utils/loginRateLimiter');
const { error } = require('../utils/response');

const BODY_BYTES = 64 * 1024;
const FIELD_BYTES = 8 * 1024;
const FIELD_COUNT = 8;
const json = express.json({ limit: BODY_BYTES });
const form = express.urlencoded({
    extended: false,
    limit: BODY_BYTES,
    parameterLimit: FIELD_COUNT,
});
const multipart = multer({
    limits: {
        fields: FIELD_COUNT,
        parts: FIELD_COUNT + 1,
        fieldSize: FIELD_BYTES,
        fieldNameSize: 100,
        files: 0,
    },
}).none();

const invalid = (res, status = 400) =>
    error(
        res,
        status === 413
            ? 'Data login terlalu besar atau jumlah kolom melebihi batas.'
            : 'Format data login tidak valid.',
        status,
        { code: status === 413 ? 'AUTH_REQUEST_TOO_LARGE' : 'AUTH_REQUEST_INVALID' }
    );

module.exports = function authRequestBody(req, res, next) {
    const legacyLogin = req.path === '/' && ['login', 'desktop_login'].includes(req.query.action);
    const resourceLogin = ['/auth/login', '/auth/desktop-login'].includes(
        req.path.replace(/\/$/, '')
    );
    const centerLogin = /^\/center\/auth\/login\/?$/i.test(req.path);
    if (req.method !== 'POST' || (!legacyLogin && !resourceLogin && !centerLogin)) return next();
    res.set('Cache-Control', 'no-store');
    // IP dibatasi sebelum JSON, form atau multipart dibaca; username baru
    // diperiksa di controller sesudah parsing dengan batas ukuran yang kecil.
    try {
        const retry = limiter.consumeIp(limiter.address(req));
        if (retry > 0) {
            res.set('Retry-After', String(retry));
            return error(res, 'Terlalu banyak permintaan login. Coba lagi nanti.', 429);
        }
        req.authIpRateLimited = true;
    } catch (failure) {
        console.error('Auth request limiter:', failure);
        return error(res, 'Layanan login sementara tidak tersedia. Coba lagi nanti.', 503);
    }
    if (Number(req.headers['content-length']) > BODY_BYTES) return invalid(res, 413);

    const parse = req.is('multipart/form-data')
        ? multipart
        : req.is('application/json')
          ? json
          : req.is('application/x-www-form-urlencoded')
            ? form
            : null;
    if (!parse) return invalid(res, 415);
    parse(req, res, (failure) => {
        if (failure) {
            const oversized =
                failure.status === 413 ||
                failure.type === 'entity.too.large' ||
                failure.type === 'parameters.too.many' ||
                [
                    'LIMIT_FIELD_COUNT',
                    'LIMIT_PART_COUNT',
                    'LIMIT_FIELD_VALUE',
                    'LIMIT_FIELD_KEY',
                ].includes(failure.code);
            return invalid(res, oversized ? 413 : 400);
        }
        if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body))
            return invalid(res);
        const entries = Object.entries(req.body);
        if (entries.length > FIELD_COUNT) return invalid(res, 413);
        for (const [key, value] of entries) {
            if (value !== null && !['string', 'number', 'boolean'].includes(typeof value))
                return invalid(res);
            if (
                Buffer.byteLength(key) > 100 ||
                Buffer.byteLength(String(value ?? '')) > FIELD_BYTES
            )
                return invalid(res, 413);
        }
        return next();
    });
};
