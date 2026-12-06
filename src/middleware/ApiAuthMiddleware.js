const db = require('../config/db');
const env = require('../config/env');
const { verifyToken } = require('../utils/jwt');
const phpAuth = require('../utils/phpAuth');
const { error } = require('../utils/response');

function denied(res, code, message = 'Unauthorized') {
  return error(res, message, 401, {code});
}

async function protect(req, res, next) {
  try {
    const cookies = phpAuth.cookies(req.headers.cookie);
    let user = null;
    let cookieError = null;
    let sessionError = null;
    // Cookie bertanda tangan tidak membutuhkan akses ke folder sesi server PHP.
    try { user = phpAuth.fromCookies(cookies, env.encryptionKey); }
    catch (failure) { cookieError = failure; }
    if (!user) {
      try { user = await phpAuth.fromSession(cookies, env.encryptionKey, env.phpSession); }
      catch (failure) { sessionError = failure; }
    }
    if (!user) {
      const header = req.headers.authorization;
      if (header?.startsWith('Bearer ')) {
        try { user = verifyToken(header.slice(7)); }
        catch { return denied(res, 'AUTH_TOKEN_INVALID', 'Invalid or expired token'); }
      } else {
        if (!cookies.user_user_id && !cookies.user_auth_sig && !cookies[env.phpSession.cookieName]) {
          return denied(res, 'AUTH_COOKIES_MISSING', 'Cookie login tidak terkirim ke API. Login ulang setelah memeriksa domain cookie PHP.');
        }
        if (!env.encryptionKey) {
          return denied(res, 'AUTH_CONFIG_MISSING', 'ENCRYPTION_KEY pada server API belum tersedia.');
        }
        if (cookieError) {
          return denied(res, 'AUTH_COOKIE_INVALID', 'Cookie login tidak dapat diverifikasi. Periksa kesamaan ENCRYPTION_KEY PHP dan API, lalu login ulang.');
        }
        if (!cookies.user_auth_sig) {
          return denied(res, 'AUTH_SIGNATURE_MISSING', 'Cookie user_auth_sig belum tersedia. Perbarui autentikasi PHP lalu login ulang.');
        }
        if (sessionError) {
          console.error('PHP session authentication:', sessionError.code || sessionError.name);
        }
        return denied(res, 'AUTH_SESSION_INVALID', 'Sesi login tidak dapat diverifikasi. Silakan login ulang.');
      }
    }
    if (!/^[1-9][0-9]*$/.test(String(user.user_id)) || !/^[1-9][0-9]*$/.test(String(user.store_id)) || typeof user.role !== 'string') {
      return denied(res, 'AUTH_IDENTITY_INVALID');
    }
    const [[current]] = await db.query('SELECT store_id,role FROM users WHERE user_id=? AND is_deleted=0', [user.user_id]);
    if (!current || String(current.store_id) !== String(user.store_id) || String(current.role).toUpperCase() !== user.role.toUpperCase()) {
      return denied(res, 'AUTH_USER_CHANGED', 'Sesi pengguna atau cabang sudah berubah. Periksa database API dan login ulang.');
    }
    req.user = user;
    next();
  } catch (failure) {
    return next(failure);
  }
}
module.exports = {protect};
