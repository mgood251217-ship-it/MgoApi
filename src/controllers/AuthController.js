const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const db = require('../config/db');
const env = require('../config/env');
const Auth = require('../models/Auth');
const LoginRequest = require('../requests/LoginRequest');
const DesktopLoginRequest = require('../requests/DesktopLoginRequest');
const LoginActivity = require('../models/LoginActivity');
const limiter = require('../utils/loginRateLimiter');
const cookies = require('../utils/authCookies');
const { signToken, verifyToken } = require('../utils/jwt');
const { comparePassword } = require('../utils/password');
const { dateTime } = require('../utils/orderValues');
const { effectiveProductionSections } = require('../utils/userProduction');
const { sendMgoNotificationHeaders } = require('../utils/cacheHelpers');
const { success, error } = require('../utils/response');
const BusinessError = require('../utils/BusinessError');

const endpoint = (handler) => async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
        if (req.user)
            try {
                sendMgoNotificationHeaders(res, req.user.store_id);
            } catch (failure) {
                console.error('Auth headers:', failure.code || failure.name);
            }
        return await handler(req, res);
    } catch (failure) {
        console.error('Auth:', failure.code || failure.name);
        return error(
            res,
            failure.business
                ? failure.message
                : 'Layanan login sementara tidak tersedia. Coba lagi nanti.',
            failure.business ? failure.status || 400 : 503,
            []
        );
    }
};

function configuration() {
    if (!env.jwt.secret || !env.encryptionKey) throw Error('JWT_SECRET/ENCRYPTION_KEY missing');
}

const address = limiter.address;

function limited(req, res, username, handoff = false) {
    const retry = req.authIpRateLimited
        ? limiter.consumeAccount(username)
        : limiter.consume(username, address(req));
    if (!retry) return false;
    res.set('Retry-After', String(retry));
    error(
        res,
        handoff
            ? 'Terlalu banyak percobaan. Coba lagi nanti.'
            : 'Terlalu banyak percobaan login. Coba lagi dalam ' +
                  Math.ceil(retry / 60) +
                  ' menit.',
        429,
        []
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
    await Auth.createSession(sid, person, expires, administrator);
    if (activity)
        await LoginActivity.logLogin(
            person,
            activity.address,
            dateTime(),
            activity.source,
            administrator
        );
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

const AuthController = {
    async login(req, res, next) {
        return endpoint(async (req, res) => {
            const { username, password, client, app } = LoginRequest.input(req);
            if (limited(req, res, username)) return;
            configuration();
            await LoginRequest.validate(req);
            const auth = await Auth.credentials(username);
            if (!auth || !(await comparePassword(password, auth.password)))
                return error(res, 'Username atau password salah!', 200, []);
            const person = await Auth.user(auth.user_id),
                store = person && (await Auth.store(person.store_id));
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
                        await fs.readFile(path.join(__dirname, '../config/version.json'), 'utf8')
                    );
                    data = {
                        ...data,
                        show_desktop_promo: true,
                        download_url_desktop: version.download_url ?? null,
                        download_url_mobile: version.download_url_mobile ?? null,
                        download_url_linux: version.download_url_linux ?? null,
                        download_url_macos: version.download_url_macos ?? null,
                    };
                } catch (error) {
                    if (!['ENOENT', 'ENOTDIR'].includes(error.code))
                        console.error('Auth promo:', error.code || error.name);
                }
            return success(res, data, 'Login Berhasil');
        })(req, res, next);
    },
    async session(req, res, next) {
        return endpoint(async (req, res) => {
            const person = await Auth.user(req.user.user_id),
                store = person && (await Auth.store(person.store_id));
            if (!person || !store) return error(res, 'Belum login.', 401, []);
            return success(res, payload(person, store, req.authToken), 'Session aktif.');
        })(req, res, next);
    },
    async desktopLogin(req, res, next) {
        return endpoint(async (req, res) => {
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
            DesktopLoginRequest.validate(req);
            const entry = await Auth.consumeTicket(ticket);
            if (!entry)
                throw new BusinessError(
                    'Tautan sudah digunakan, kedaluwarsa, atau berasal dari server berbeda. Klik Kelola kembali dari Center.'
                );
            const person = await Auth.ticketUser(entry),
                store = await Auth.store(person.store_id);
            if (!store) throw new BusinessError('Toko tidak tersedia.');
            const native = await issue(person, entry.administrator_id, {
                address: address(req),
                source: 'DESKTOP',
            });
            cookies.issue(req, res, person, store, native.token, native.expires);
            return success(res, payload(person, store, native.token), 'Session aktif.');
        })(req, res, next);
    },
    async logout(req, res, next) {
        return endpoint(async (req, res) => {
            await Auth.deleteSession(req.authSid);
            cookies.clear(req, res);
            return success(res, [], 'Berhasil logout');
        })(req, res, next);
    },
    async testConnection(req, res, next) {
        return endpoint(async (req, res) => {
            const [[row]] = await db.query({
                sql: 'SELECT NOW() AS server_time',
                dateStrings: true,
            });
            return success(
                res,
                {
                    ...row,
                    site_key: process.env.RECAPTCHA_SITE_KEY || '',
                },
                'Database Connected'
            );
        })(req, res, next);
    },
};

module.exports = AuthController;
