const db = require('../config/db');
const env = require('../config/env');
const { verifyToken } = require('../utils/jwt');
const phpAuth = require('../utils/phpAuth');
const { error } = require('../utils/response');

function denied(res, code, message = 'Unauthorized') {
  return error(res, message, 401, { code });
}

async function protect(req, res, next) {
  try {
    const cookies = phpAuth.cookies(req.headers.cookie);
    let user = null;
    let cookieError = null;
    let sessionError = null;
    const nativeToken = req.headers.authorization?.startsWith('Bearer ')
      ? req.headers.authorization.slice(7)
      : cookies.mgo_api_token;
    if (nativeToken) {
      try {
        user = verifyToken(nativeToken);
      } catch {
        return denied(res, 'AUTH_TOKEN_INVALID', 'Invalid or expired token');
      }
      req.authToken = nativeToken;
      req.authSid = user.sid || null;
      if (req.authSid && !/^[a-f0-9]{64}$/.test(req.authSid))
        return denied(res, 'AUTH_TOKEN_INVALID');
    } else {
      try {
        user = phpAuth.fromCookies(cookies, env.encryptionKey);
      } catch (failure) {
        cookieError = failure;
      }
      if (!user)
        try {
          user = await phpAuth.fromSession(cookies, env.encryptionKey, env.phpSession);
        } catch (failure) {
          sessionError = failure;
        }
      if (!user) {
        if (!cookies.user_user_id && !cookies.user_auth_sig && !cookies[env.phpSession.cookieName])
          return denied(res, 'AUTH_COOKIES_MISSING', 'Belum login.');
        if (!env.encryptionKey)
          return denied(
            res,
            'AUTH_CONFIG_MISSING',
            'ENCRYPTION_KEY pada server API belum tersedia.'
          );
        if (cookieError)
          return denied(
            res,
            'AUTH_COOKIE_INVALID',
            'Cookie login tidak dapat diverifikasi. Periksa kesamaan ENCRYPTION_KEY PHP dan API, lalu login ulang.'
          );
        if (!cookies.user_auth_sig)
          return denied(
            res,
            'AUTH_SIGNATURE_MISSING',
            'Cookie user_auth_sig belum tersedia. Perbarui autentikasi PHP lalu login ulang.'
          );
        if (sessionError)
          console.error('PHP session authentication:', sessionError.code || sessionError.name);
        return denied(
          res,
          'AUTH_SESSION_INVALID',
          'Sesi login tidak dapat diverifikasi. Silakan login ulang.'
        );
      }
    }
    if (
      !/^[1-9][0-9]*$/.test(String(user.user_id)) ||
      !/^[1-9][0-9]*$/.test(String(user.store_id)) ||
      typeof user.role !== 'string'
    ) {
      return denied(res, 'AUTH_IDENTITY_INVALID');
    }
    const [[current]] = req.authSid
      ? await db.query(
          'SELECT u.store_id,u.role FROM users u JOIN mgo_auth_sessions a ON a.user_id=u.user_id AND a.store_id=u.store_id WHERE u.user_id=? AND u.is_deleted=0 AND a.id=? AND a.expires_at>?',
          [user.user_id, require('../models/Auth').hash(req.authSid), Math.floor(Date.now() / 1000)]
        )
      : await db.query('SELECT store_id,role FROM users WHERE user_id=? AND is_deleted=0', [
          user.user_id,
        ]);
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
