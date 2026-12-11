const assert = require('node:assert/strict');
const env = require('../src/config/env');
const { validate } = require('../src/requests/center/AuthRequest');

const req = {
    hostname: 'api.mgood.my.id',
    ip: '192.0.2.1',
    body: { 'g-recaptcha-response': 'test-token' },
};
const fetchOriginal = global.fetch;
const secretOriginal = env.recaptcha.secret;
const originOriginal = env.centerOrigin;
const originsOriginal = env.centerOrigins;
let response = {},
    connectionFailure = false;
global.fetch = async (url, options) => {
    assert.equal(url, 'https://www.google.com/recaptcha/api/siteverify');
    assert.equal(options.body.get('secret'), 'test-center-secret');
    if (connectionFailure) throw Error('network');
    return { json: async () => response };
};
(async () => {
    env.centerOrigin = 'https://center.mgood.my.id';
    env.centerOrigins = ['https://center.mgood.my.id', 'https://second-center.mgood.my.id'];
    env.recaptcha.secret = '';
    await assert.rejects(validate(req), /Konfigurasi reCAPTCHA Center belum lengkap/);
    env.recaptcha.secret = 'test-center-secret';
    await assert.rejects(validate({ ...req, body: {} }), /belum tersedia/);
    response = { success: false, 'error-codes': ['invalid-input-secret'] };
    await assert.rejects(validate(req), /Konfigurasi reCAPTCHA Center tidak valid/);
    response = { success: false, 'error-codes': ['timeout-or-duplicate'] };
    await assert.rejects(validate(req), /Verifikasi reCAPTCHA gagal/);
    response = { success: true, score: 0.9, action: 'login', hostname: 'wrong.example' };
    await assert.rejects(validate(req), /Verifikasi domain Center gagal/);
    response.hostname = 'center.mgood.my.id';
    response.score = 0.1;
    await assert.rejects(validate(req), /Verifikasi keamanan belum berhasil/);
    response.score = 0.9;
    response.action = 'other';
    await assert.rejects(validate(req), /Verifikasi keamanan belum berhasil/);
    response.action = 'login';
    await validate(req);
    response.hostname = 'second-center.mgood.my.id';
    await validate(req);
    connectionFailure = true;
    await assert.rejects(validate(req), /tidak dapat dihubungi/);
    await validate({ hostname: 'localhost', ip: '127.0.0.1', body: {} });
    console.log(
        'PASS: 11 Center reCAPTCHA checks; configuration, token, hostname, score/action, network and local access.'
    );
})()
    .catch((error) => {
        console.error(error);
        process.exitCode = 1;
    })
    .finally(() => {
        global.fetch = fetchOriginal;
        env.recaptcha.secret = secretOriginal;
        env.centerOrigin = originOriginal;
        env.centerOrigins = originsOriginal;
    });
