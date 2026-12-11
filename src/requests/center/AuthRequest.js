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
    if (!env.recaptcha.secret)
        throw new BusinessError(
            'Konfigurasi reCAPTCHA Center belum lengkap. Hubungi administrator.'
        );
    if (typeof token !== 'string' || !token)
        throw new BusinessError(
            'Verifikasi reCAPTCHA belum tersedia. Muat ulang halaman lalu coba lagi.'
        );
    let result;
    try {
        const response = await fetch('https://www.google.com/recaptcha/api/siteverify', {
            method: 'POST',
            body: new URLSearchParams({ secret: env.recaptcha.secret, response: token }),
            signal: AbortSignal.timeout(5000),
        });
        result = await response.json();
    } catch {
        throw new BusinessError('Verifikasi reCAPTCHA tidak dapat dihubungi. Coba lagi.');
    }
    if (!result?.success) {
        if (
            Array.isArray(result?.['error-codes']) &&
            result['error-codes'].includes('invalid-input-secret')
        )
            throw new BusinessError(
                'Konfigurasi reCAPTCHA Center tidak valid. Hubungi administrator.'
            );
        throw new BusinessError('Verifikasi reCAPTCHA gagal. Muat ulang halaman lalu coba lagi.');
    }
    const centerHostnames = env.centerOrigins.map((origin) =>
        new URL(origin).hostname.toLowerCase()
    );
    if (
        typeof result.hostname !== 'string' ||
        !centerHostnames.includes(result.hostname.toLowerCase())
    )
        throw new BusinessError(
            'Verifikasi domain Center gagal. Periksa CENTER_ORIGIN pada Express.'
        );
    if (typeof result.score !== 'number' || result.score < 0.5 || result.action !== 'login')
        throw new BusinessError(
            'Verifikasi keamanan belum berhasil. Muat ulang halaman lalu coba lagi.'
        );
}
module.exports = { input, validate };
