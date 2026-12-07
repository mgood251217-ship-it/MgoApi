const env = require('../config/env');
const { error } = require('../utils/response');

const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);
const allowed = (origin) => origin !== 'null' && env.allowedOrigins.includes(origin);

function denied(res) {
    return error(res, 'Asal permintaan tidak diizinkan.', 403, { code: 'CSRF_ORIGIN_DENIED' });
}

module.exports = function csrfProtection(req, res, next) {
    if (safeMethods.has(req.method)) return next();

    // CORS saja tidak menghentikan POST form dari situs lain. Origin diverifikasi
    // sebelum body dibaca, termasuk pada endpoint login yang belum memiliki sesi.
    const origin = req.headers.origin;
    if (origin !== undefined) return allowed(origin) ? next() : denied(res);

    // Bearer bukan kredensial yang otomatis ditempelkan browser. Keabsahan token
    // dan sesi tetap diperiksa ApiAuthMiddleware, bukan oleh pemeriksaan CSRF ini.
    if (/^Bearer \S+$/.test(req.headers.authorization || '')) return next();

    const referer = req.headers.referer;
    if (referer !== undefined) {
        try {
            return allowed(new URL(referer).origin) ? next() : denied(res);
        } catch {
            return denied(res);
        }
    }

    // Cookie tanpa asal yang dapat diverifikasi harus ditolak, bukan dianggap
    // request terpercaya. Klien native tanpa cookie/metadata browser tetap bisa login.
    const site = req.headers['sec-fetch-site'];
    if (req.headers.cookie || (site && site !== 'none')) return denied(res);
    return next();
};
