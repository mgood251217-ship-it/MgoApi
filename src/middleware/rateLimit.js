const { ipKeyGenerator, rateLimit } = require('express-rate-limit');
const crypto = require('crypto');
const env = require('../config/env');
const { error } = require('../utils/response');

const positiveInteger = (value, fallback) => {
    const parsed = Number(value);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
};

const hash = (value) => crypto.createHash('sha256').update(value).digest('hex');

const apiRateLimit = rateLimit({
    windowMs: positiveInteger(env.rateLimit.windowMinutes, 15) * 60 * 1000,
    limit: positiveInteger(env.rateLimit.maxRequests, 300),
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => {
        const ip = String(req.ip || req.socket.remoteAddress || 'UNKNOWN');
        const authorization = req.get('Authorization') || '';
        const storeId = req.get('X-MGO-Store-ID') || '';
        return hash([ipKeyGenerator(ip), authorization, storeId].join('|'));
    },
    message: 'Terlalu banyak permintaan. Silakan coba lagi nanti.',
    handler: (req, res, _next, options) => {
        res.set('Retry-After', String(Math.ceil(options.windowMs / 1000)));
        return error(res, 'Terlalu banyak permintaan. Silakan coba lagi nanti.', 429);
    },
});

module.exports = apiRateLimit;
