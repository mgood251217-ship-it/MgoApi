const env = require('../config/env');
const limiter = require('../utils/loginRateLimiter');
const BusinessError = require('../utils/BusinessError');

function input(req) {
    const client = req.get('X-Client-Type');
    return {
        username:
            typeof req.body.username === 'string' ? req.body.username.trim().toLowerCase() : '',
        password: typeof req.body.password === 'string' ? req.body.password : '',
        client,
        app: ['desktop-app', 'mobile-app'].includes(client),
    };
}

function invalid(message) {
    const error = new BusinessError(message);
    // Login lama mengembalikan HTTP 200 untuk kegagalan reCAPTCHA.
    error.status = 200;
    throw error;
}

async function validate(req) {
    const { app } = input(req);
    const local =
        env.localHosts.includes(req.hostname) &&
        ['127.0.0.1', '::1'].includes(limiter.address(req));
    if (app || local) return;

    const token = req.body['g-recaptcha-response'];
    if (!token) invalid('reCAPTCHA tidak valid!');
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
        invalid('Gagal memverifikasi reCAPTCHA. Coba lagi.');
    }
    if (
        !valid?.success ||
        typeof valid.score !== 'number' ||
        valid.score < 0.5 ||
        valid.action !== 'login'
    )
        invalid('Aktivitas mencurigakan terdeteksi!');
}

module.exports = { input, validate };
