const path = require('path');

process.env.TZ = process.env.TZ || 'Asia/Jakarta';

const centerOrigins = (
    process.env.CENTER_ORIGINS?.trim() ||
    process.env.CENTER_ORIGIN?.trim() ||
    'https://center.mgood.my.id'
)
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);

if (!centerOrigins.length) centerOrigins.push('https://center.mgood.my.id');

const trustProxyValue = process.env.TRUST_PROXY?.trim();
const trustProxy = !trustProxyValue
    ? 'loopback'
    : trustProxyValue.toLowerCase() === 'false'
      ? false
      : trustProxyValue;

module.exports = {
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
            ...centerOrigins,
        ]),
    ],

    baseUrl: process.env.BASE_URL || '',
    centerOrigins,
    centerOrigin: centerOrigins[0],
    uploadUrl: (process.env.BASE_URL_UPLOAD || '').trim().replace(/\/+$/, ''),
    authStatePath:
        process.env.AUTH_STATE_PATH ||
        path.join(process.env.BASE_PATH_UPLOAD || path.resolve(__dirname, '../..'), 'temp/auth'),
    trustProxy,
    rateLimit: {
        windowMinutes: Number(process.env.RATE_LIMIT_WINDOW_MINUTES || 15),
        maxRequests: Number(process.env.RATE_LIMIT_MAX_REQUESTS || 300),
    },
    ably: {
        key: (process.env.ABLY_API_KEY || '').trim(),
        prefix: process.env.ABLY_CHANNEL_PREFIX || 'mgo:notifications',
    },

    recaptcha: {
        secret: process.env.RECAPTCHA_SECRET_KEY || process.env.RECAPTCHA_SECRET || '',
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
