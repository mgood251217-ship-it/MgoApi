const path = require('path');
const dotenv = require('dotenv');

const envPath = process.env.ENV_PATH || path.resolve(__dirname, '../../../.env');

if (process.env.NODE_ENV !== 'production') {
    dotenv.config({ path: envPath });
}

process.env.TZ = process.env.TZ || 'Asia/Jakarta';

module.exports = {
    envPath,

    port: Number(process.env.PORT || 5000),

    db: {
        host: process.env.DB_HOST,
        port: Number(process.env.DB_PORT || 3306),
        user: process.env.DB_USER,
        password: process.env.DB_PASS,
        name: process.env.DB_NAME,
    },

    jwt: {
        secret: process.env.JWT_SECRET,
        expiresIn: process.env.JWT_EXPIRES_IN || '7d',
    },

    allowedOrigins: [
        ...new Set([
            ...(
                process.env.ALLOWED_ORIGINS ||
                'http://localhost:51730,http://localhost:5173,https://mgood.my.id'
            )
                .split(',')
                .map((value) => value.trim())
                .filter(Boolean),
            'http://tauri.localhost',
            'https://tauri.localhost',
            'tauri://localhost',
            process.env.CENTER_ORIGIN || 'https://center.mgood.my.id',
        ]),
    ],

    baseUrl: process.env.BASE_URL || '',
    centerOrigin: process.env.CENTER_ORIGIN || 'https://center.mgood.my.id',
    uploadUrl: (process.env.BASE_URL_UPLOAD || '').trim().replace(/\/+$/, ''),
    appVersionFile: process.env.APP_VERSION_FILE || '',
    authStatePath:
        process.env.AUTH_STATE_PATH ||
        path.join(process.env.BASE_PATH_UPLOAD || path.resolve(__dirname, '../..'), 'temp/auth'),
    trustProxy: process.env.TRUST_PROXY || false,
    ably: {
        key: (process.env.ABLY_API_KEY || '').trim(),
        prefix: process.env.ABLY_CHANNEL_PREFIX || 'mgo:notifications',
    },

    centerRecaptchaSecret:
        process.env.CENTER_RECAPTCHA_SECRET_KEY ||
        process.env.RECAPTCHA_SECRET_KEY ||
        process.env.RECAPTCHA_SECRET ||
        '',

    recaptcha: {
        secret: process.env.RECAPTCHA_SECRET || process.env.RECAPTCHA_SECRET_KEY || '',
    },

    encryptionKey: process.env.ENCRYPTION_KEY,
    uploadPath: process.env.BASE_PATH_UPLOAD || path.resolve(__dirname, '../..'),
    phpSession: {
        path: process.env.PHP_SESSION_PATH || '',
        cookieName: process.env.PHP_SESSION_COOKIE || 'PHPSESSID',
        serializer: process.env.PHP_SESSION_SERIALIZER || 'php',
        maxAge: Number(process.env.PHP_SESSION_MAX_AGE || 1440),
    },

    localHosts: (process.env.LOCAL_HOSTS || 'localhost,192.168.100.110,127.0.0.1,::1')
        .split(',')
        .map((value) => value.trim()),
};
