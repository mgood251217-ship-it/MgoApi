const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const env = require('../../config/env');
const model = require('../../models/center/Auth');
const Request = require('../../requests/center/AuthRequest');
const limiter = require('../../utils/loginRateLimiter');
const { comparePassword } = require('../../utils/password');
const { success, error } = require('../../utils/response');
const asyncHandler = require('../../middleware/asyncHandler');

const login = asyncHandler(async (req, res) => {
    const { username, password } = Request.input(req);
    const retry = limiter.consumeAccount('center:' + username);
    if (retry) {
        res.set('Retry-After', String(retry));
        return error(res, 'Terlalu banyak percobaan login. Coba lagi nanti.', 429);
    }
    await Request.validate(req);
    const person = await model.credentials(username);
    if (!person || !(await comparePassword(password, person.password)))
        return error(res, 'Login tidak berhasil. Periksa data dan coba lagi.', 401);
    const sid = crypto.randomBytes(32).toString('hex');
    const token = jwt.sign({ administrator_id: person.administrator_id, sid }, env.jwt.secret, {
        algorithm: 'HS256',
        audience: 'mgo-center',
        expiresIn: '8h',
    });
    await model.createSession(sid, person, jwt.decode(token).exp);
    delete person.password;
    return success(res, { administrator: person, token }, 'Login Berhasil');
});
const session = (req, res) => success(res, { administrator: req.administrator }, 'Session aktif.');
const logout = asyncHandler(async (req, res) => {
    await model.deleteSession(req.centerSid);
    return success(res, [], 'Berhasil logout');
});
module.exports = { login, session, logout };
