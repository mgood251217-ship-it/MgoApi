const env = require('../../config/env');
const limiter = require('../../utils/loginRateLimiter');
const BusinessError = require('../../utils/BusinessError');

function input(req) {
    const body = req.body || {};
    return {
        username: typeof body.usernames === 'string' ? body.usernames.trim().toLowerCase() : '',
        password: typeof body.password === 'string' ? body.password : '',
    };
}
async function validate(req) {
    const local =
        env.localHosts.includes(req.hostname) &&
        ['127.0.0.1', '::1'].includes(limiter.address(req));
    if (local) return;
    const token = req.body['g-recaptcha-response'];
    if (!env.recaptcha.secret || typeof token !== 'string' || !token)
        throw new BusinessError('Login tidak berhasil. Periksa data dan coba lagi.');
    let result;
    try {
        const response = await fetch('https://www.google.com/recaptcha/api/siteverify', {
            method: 'POST',
            body: new URLSearchParams({ secret: env.recaptcha.secret, response: token }),
            signal: AbortSignal.timeout(5000),
        });
        result = await response.json();
    } catch {
        throw new BusinessError('Login tidak berhasil. Periksa data dan coba lagi.');
    }
    if (
        !result?.success ||
        typeof result.score !== 'number' ||
        result.score < 0.5 ||
        result.action !== 'login' ||
        String(result.hostname).toLowerCase() !== new URL(env.centerOrigin).hostname.toLowerCase()
    )
        throw new BusinessError('Login tidak berhasil. Periksa data dan coba lagi.');
}
module.exports = { input, validate };
