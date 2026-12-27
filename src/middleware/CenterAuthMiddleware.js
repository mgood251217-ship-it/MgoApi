const jwt = require('jsonwebtoken');
const env = require('../config/env');
const db = require('../config/db');
const Auth = require('../models/center/Auth');
const { error } = require('../utils/response');
const asyncHandler = require('./asyncHandler');

const protect = asyncHandler(async (req, res, next) => {
    const token = req.get('Authorization');
    if (!token?.startsWith('Bearer ')) return error(res, 'Silakan login Center kembali.', 401);
    let claims;
    try {
        claims = jwt.verify(token.slice(7), env.jwt.secret, {
            algorithms: ['HS256'],
            audience: 'mgo-center',
        });
    } catch {
        return error(res, 'Sesi Center tidak valid atau kedaluwarsa.', 401);
    }
    if (
        !/^[1-9]\d*$/.test(String(claims.administrator_id)) ||
        !/^[a-f0-9]{64}$/.test(claims.sid || '')
    )
        return error(res, 'Sesi Center tidak valid.', 401);
    const person = await Auth.current(claims.sid, claims.administrator_id, db);
    if (!person) return error(res, 'Sesi Center sudah berubah. Silakan login kembali.', 401);
    req.administrator = person;
    req.centerSid = claims.sid;
    return next();
});
function all(req, res, next) {
    if (req.administrator.access !== 'ALL')
        return error(res, 'Halaman ini hanya untuk akun dengan akses ALL.', 403);
    return next();
}
module.exports = { protect, all };
