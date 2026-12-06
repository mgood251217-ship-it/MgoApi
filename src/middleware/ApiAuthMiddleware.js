const db = require('../config/db');
const env = require('../config/env');
const { verifyToken } = require('../utils/jwt');
const phpAuth = require('../utils/phpAuth');
const { error } = require('../utils/response');

async function protect(req, res, next) {
  try {
    const cookies = phpAuth.cookies(req.headers.cookie);
    let user = await phpAuth.fromSession(cookies, env.encryptionKey, env.phpSession);
    if (!user) user = phpAuth.fromCookies(cookies, env.encryptionKey);
    if (!user) {
      const header = req.headers.authorization;
      if (!header?.startsWith('Bearer ')) return error(res, 'Unauthorized', 401);
      try { user = verifyToken(header.slice(7)); } catch { return error(res, 'Invalid or expired token', 401); }
    }
    if (!/^[1-9][0-9]*$/.test(String(user.user_id)) || !/^[1-9][0-9]*$/.test(String(user.store_id)) || typeof user.role !== 'string') return error(res, 'Unauthorized', 401);
    const [[current]] = await db.query('SELECT store_id,role FROM users WHERE user_id=? AND is_deleted=0', [user.user_id]);
    if (!current || String(current.store_id) !== String(user.store_id) || String(current.role).toUpperCase() !== user.role.toUpperCase()) return error(res, 'Unauthorized', 401);
    req.user = user; next();
  } catch (e) {
    if (e.code && !['ERR_OSSL_BAD_DECRYPT', 'ERR_OSSL_WRONG_FINAL_BLOCK_LENGTH'].includes(e.code)) return next(e);
    return error(res, 'Unauthorized', 401);
  }
}
module.exports = { protect };
