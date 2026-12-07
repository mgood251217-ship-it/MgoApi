const db = require('../config/db');
const { verifyToken } = require('../utils/jwt');
const phpAuth = require('../utils/phpAuth');
const { error } = require('../utils/response');

function denied(res, code, message = 'Unauthorized') {
    return error(res, message, 401, { code });
}

async function protect(req, res, next) {
    try {
        const cookies = phpAuth.cookies(req.headers.cookie);
        const nativeToken = req.headers.authorization?.startsWith('Bearer ')
            ? req.headers.authorization.slice(7)
            : cookies.mgo_api_token;
        if (!nativeToken) return denied(res, 'AUTH_TOKEN_MISSING', 'Silakan login ulang.');
        let user;
        try {
            user = verifyToken(nativeToken);
        } catch {
            return denied(res, 'AUTH_TOKEN_INVALID', 'Invalid or expired token');
        }
        // Setiap token harus terikat pada sesi server. Cookie identitas PHP dan
        // PHPSESSID tidak boleh menghidupkan kembali sesi yang telah dicabut.
        if (typeof user.sid !== 'string' || !/^[a-f0-9]{64}$/.test(user.sid))
            return denied(res, 'AUTH_TOKEN_INVALID', 'Silakan login ulang.');
        req.authToken = nativeToken;
        req.authSid = user.sid;
        if (
            !/^[1-9][0-9]*$/.test(String(user.user_id)) ||
            !/^[1-9][0-9]*$/.test(String(user.store_id)) ||
            typeof user.role !== 'string'
        ) {
            return denied(res, 'AUTH_IDENTITY_INVALID');
        }
        const [[current]] = await db.query(
            'SELECT u.store_id,u.role FROM users u JOIN mgo_auth_sessions a ON a.user_id=u.user_id AND a.store_id=u.store_id WHERE u.user_id=? AND u.is_deleted=0 AND a.id=? AND a.expires_at>?',
            [
                user.user_id,
                require('../models/Auth').hash(req.authSid),
                Math.floor(Date.now() / 1000),
            ]
        );
        if (
            !current ||
            String(current.store_id) !== String(user.store_id) ||
            String(current.role).toUpperCase() !== user.role.toUpperCase()
        ) {
            return denied(
                res,
                'AUTH_USER_CHANGED',
                'Sesi pengguna atau cabang sudah berubah. Periksa database API dan login ulang.'
            );
        }
        req.user = user;
        next();
    } catch (failure) {
        return next(failure);
    }
}

module.exports = { protect };
