const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const env = require('../../config/env');
const Auth = require('../../models/center/Auth');
const Request = require('../../requests/center/AuthRequest');
const limiter = require('../../utils/loginRateLimiter');
const { comparePassword } = require('../../utils/password');
const { success, error } = require('../../utils/response');

const AuthController = {
    async login(req, res) {
        const { username, password } = Request.input(req);
        const retry = limiter.consumeAccount('center:' + username);
        if (retry) {
            res.set('Retry-After', String(retry));
            return error(res, 'Terlalu banyak percobaan login. Coba lagi nanti.', 429);
        }
        await Request.validate(req);
        const person = await Auth.credentials(username);
        if (!person || !(await comparePassword(password, person.password)))
            return error(res, 'Login tidak berhasil. Periksa data dan coba lagi.', 401);
        const sid = crypto.randomBytes(32).toString('hex');
        const token = jwt.sign({ administrator_id: person.administrator_id, sid }, env.jwt.secret, {
            algorithm: 'HS256',
            audience: 'mgo-center',
            expiresIn: '8h',
        });
        await Auth.createSession(sid, person, jwt.decode(token).exp);
        delete person.password;
        return success(res, { administrator: person, token }, 'Login Berhasil');
    },
    session(req, res) {
        return success(res, { administrator: req.administrator }, 'Session aktif.');
    },
    async logout(req, res) {
        await Auth.deleteSession(req.centerSid);
        return success(res, [], 'Berhasil logout');
    },
};

module.exports = AuthController;
