const crypto = require('crypto');
const net = require('net');
const fs = require('fs/promises');
const path = require('path');
const db = require('../config/db');
const env = require('../config/env');
const model = require('../models/Auth');
const LoginActivity = require('../models/LoginActivity');
const limiter = require('../utils/loginRateLimiter');
const cookies = require('../utils/authCookies');
const { signToken, verifyToken } = require('../utils/jwt');
const { comparePassword } = require('../utils/password');
const { dateTime } = require('../utils/orderValues');
const { effectiveProductionSections } = require('../utils/userProduction');
const { sendMgoNotificationHeaders } = require('../utils/cacheHelpers');
const BusinessError = require('../utils/BusinessError');
const asyncHandler = require('../middleware/asyncHandler');

function reply(req, res, ok, message, data = [], status = 200) {
    if (req.user)
        try {
            sendMgoNotificationHeaders(res, req.user.store_id);
        } catch (error) {
            console.error('Auth headers:', error.code || error.name);
        }
    return res.status(status).json({ success: ok, message, data });
}

const endpoint = (handler) =>
    asyncHandler(async (req, res) => {
        res.set('Cache-Control', 'no-store');
        try {
            return await handler(req, res);
        } catch (error) {
            console.error('Auth:', error.code || error.name);
            return reply(
                req,
                res,
                false,
                error.business
                    ? error.message
                    : 'Layanan login sementara tidak tersedia. Coba lagi nanti.',
                [],
                error.business ? error.status || 400 : 503
            );
        }
    });

function configuration() {
    if (!env.jwt.secret || !env.encryptionKey) throw Error('JWT_SECRET/ENCRYPTION_KEY missing');
}

function address(req) {
    const value = String(req.ip || req.socket.remoteAddress || '').replace(/^::ffff:/, '');
    return net.isIP(value) ? value : 'UNKNOWN';
}

function limited(req, res, username, handoff = false) {
    const retry = limiter.consume(username, address(req));
    if (!retry) return false;
    res.set('Retry-After', String(retry));
    reply(
        req,
        res,
        false,
        handoff
            ? 'Terlalu banyak percobaan. Coba lagi nanti.'
            : 'Terlalu banyak percobaan login. Coba lagi dalam ' +
                  Math.ceil(retry / 60) +
                  ' menit.',
        [],
        429
    );
    return true;
}

async function issue(person, administrator = null, activity = null) {
    configuration();
    const sid = crypto.randomBytes(32).toString('hex'),
        token = signToken({
            user_id: person.user_id,
            store_id: person.store_id,
            role: person.role,
            username: person.username,
            sid,
            administrator_id: administrator,
        }),
        expires = verifyToken(token).exp;
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();
        const auth = model.forConnection(connection);
        await auth.createSession(sid, person, expires, administrator);
        if (activity)
            await LoginActivity.forConnection(connection).logLogin(
                person,
                activity.address,
                dateTime(),
                activity.source,
                administrator
            );
        await connection.commit();
    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
    return { token, expires };
}

function payload(person, store, token) {
    const base = env.uploadUrl.replace(/\/+$/, '');
    return {
        user: {
            user_id: Number(person.user_id),
            role: person.role,
            production_sections: effectiveProductionSections(
                person.production_sections,
                person.role
            ),
            username: person.username,
            initial: person.initial,
            name: person.name,
            foto: person.picture || '',
            foto_link: base + '/image/user/' + (person.picture || 'default.png'),
        },
        store: {
            store_id: Number(person.store_id),
            name: store.name,
            address: store.address,
            logo: store.logo,
            logo_link: base + '/image/store/' + (store.logo || 'default.jpg'),
        },
        administrator: false,
        token,
    };
}

const login = endpoint(async (req, res) => {
    const username =
            typeof req.body.username === 'string' ? req.body.username.trim().toLowerCase() : '',
        password = typeof req.body.password === 'string' ? req.body.password : '';
    if (limited(req, res, username)) return;
    configuration();
    const client = req.get('X-Client-Type'),
        app = ['desktop-app', 'mobile-app'].includes(client),
        local =
            env.localHosts.includes(req.hostname) && ['127.0.0.1', '::1'].includes(address(req));
    if (!app && !local) {
        const token = req.body['g-recaptcha-response'];
        if (!token) return reply(req, res, false, 'reCAPTCHA tidak valid!');
        let valid;
        try {
            const body = new URLSearchParams({ secret: env.recaptcha.secret, response: token });
            const response = await fetch('https://www.google.com/recaptcha/api/siteverify', {
                method: 'POST',
                body,
                signal: AbortSignal.timeout(5000),
            });
            valid = await response.json();
        } catch {
            return reply(req, res, false, 'Gagal memverifikasi reCAPTCHA. Coba lagi.');
        }
        if (
            !valid?.success ||
            typeof valid.score !== 'number' ||
            valid.score < 0.5 ||
            valid.action !== 'login'
        )
            return reply(req, res, false, 'Aktivitas mencurigakan terdeteksi!');
    }
    const auth = await model.credentials(username);
    if (!auth || !(await comparePassword(password, auth.password)))
        return reply(req, res, false, 'Username atau password salah!');
    const person = await model.user(auth.user_id),
        store = person && (await model.store(person.store_id));
    if (!store) throw new BusinessError('Toko tidak tersedia.');
    const native = await issue(person, null, {
        address: address(req),
        source: app ? (client === 'desktop-app' ? 'DESKTOP' : 'MOBILE') : 'WEB',
    });
    cookies.issue(req, res, person, store, native.token, native.expires);
    let data = payload(person, store, native.token);
    if (!app)
        try {
            const version = JSON.parse(
                await fs.readFile(
                    env.appVersionFile || path.join(__dirname, 'version.json'),
                    'utf8'
                )
            );
            data = {
                ...data,
                show_desktop_promo: true,
                download_url_desktop: version.download_url ?? null,
                download_url_mobile: version.download_url_mobile ?? null,
            };
        } catch (error) {
            if (!['ENOENT', 'ENOTDIR'].includes(error.code))
                console.error('Auth promo:', error.code || error.name);
        }
    return reply(req, res, true, 'Login Berhasil', data);
});
const session = endpoint(async (req, res) => {
    const person = await model.user(req.user.user_id),
        store = person && (await model.store(person.store_id));
    if (!person || !store) return reply(req, res, false, 'Belum login.', [], 401);
    return reply(req, res, true, 'Session aktif.', payload(person, store, req.authToken));
});
const desktopLogin = endpoint(async (req, res) => {
    const ticket = req.body.ticket;
    if (
        limited(
            req,
            res,
            'desktop-handoff:' +
                crypto
                    .createHash('sha256')
                    .update(typeof ticket === 'string' ? ticket : '')
                    .digest('hex'),
            true
        )
    )
        return;
    configuration();
    if (typeof ticket !== 'string' || !/^[a-f0-9]{64}$/.test(ticket))
        throw new BusinessError('Tautan MGO tidak valid. Klik Kelola kembali dari Center.');
    const entry = await model.consumeTicket(ticket);
    if (!entry)
        throw new BusinessError(
            'Tautan sudah digunakan, kedaluwarsa, atau berasal dari server berbeda. Klik Kelola kembali dari Center.'
        );
    const person = await model.ticketUser(entry),
        store = await model.store(person.store_id);
    if (!store) throw new BusinessError('Toko tidak tersedia.');
    const native = await issue(person, entry.administrator_id, {
        address: address(req),
        source: 'DESKTOP',
    });
    cookies.issue(req, res, person, store, native.token, native.expires);
    return reply(req, res, true, 'Session aktif.', payload(person, store, native.token));
});
const logout = endpoint(async (req, res) => {
    await model.deleteSession(req.authSid);
    cookies.clear(req, res);
    return reply(req, res, true, 'Berhasil logout');
});
const testConnection = endpoint(async (req, res) => {
    const [[row]] = await db.query({ sql: 'SELECT NOW() AS server_time', dateStrings: true });
    return reply(req, res, true, 'Database Connected', {
        ...row,
        site_key: process.env.RECAPTCHA_SITE_KEY || '',
    });
});
module.exports = { login, session, desktopLogin, logout, testConnection };
