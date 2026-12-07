const crypto = require('crypto');
const env = require('../config/env');
const { encrypt } = require('../utils/orderValues');

function options(req) {
    const production = req.hostname === 'mgood.my.id' || req.hostname?.endsWith('.mgood.my.id'),
        secure = production || req.secure;
    return {
        path: '/',
        ...(production ? { domain: '.mgood.my.id' } : {}),
        httpOnly: true,
        secure,
        sameSite: secure ? 'none' : 'lax',
    };
}

function issue(req, res, person, store, token, expires) {
    const fields = {
        user_id: String(person.user_id),
        username: person.username,
        name: person.name,
        initial: person.initial,
        store_id: String(person.store_id),
        role: person.role,
        foto: person.picture || '',
        store_name: store.name,
        store_address: store.address || '',
        store_logo: store.logo || '',
    };
    const names = [
        'user_user_id',
        'user_username',
        'user_name',
        'user_initial',
        'user_store_id',
        'user_role',
        'user_foto',
        'store_name',
        'store_address',
        'store_logo',
    ];
    const encrypted = Object.fromEntries(
        Object.entries(fields).map(([key, value]) => [key, encrypt(value ?? '')])
    );
    const opts = { ...options(req), maxAge: 86400000 };
    Object.entries(encrypted).forEach(([, value], index) => res.cookie(names[index], value, opts));
    const key = crypto
        .createHmac('sha256', env.encryptionKey)
        .update('mgo-auth-cookie-v1')
        .digest();
    res.cookie(
        'user_auth_sig',
        crypto.createHmac('sha256', key).update(JSON.stringify(encrypted)).digest('hex'),
        opts
    );
    res.cookie('mgo_api_token', token, {
        ...options(req),
        maxAge: Math.max(0, expires * 1000 - Date.now()),
    });
    res.clearCookie('user_mode', options(req));
}

function clear(req, res) {
    for (const name of [
        'user_user_id',
        'user_username',
        'user_name',
        'user_initial',
        'user_store_id',
        'user_role',
        'user_foto',
        'store_name',
        'store_address',
        'store_logo',
        'user_auth_sig',
        'user_mode',
        'mgo_api_token',
        env.phpSession.cookieName,
    ])
        res.clearCookie(name, options(req));
}

module.exports = { issue, clear };
