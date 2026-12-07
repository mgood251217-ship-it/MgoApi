const path = require('path');
const crypto = require('crypto');
const env = require('../config/env');
const { writeMgoCacheFile } = require('../utils/cacheHelpers');

const hash = (value) => crypto.createHash('sha256').update(value).digest('hex');

function consume(username, address, now = Math.floor(Date.now() / 1000)) {
    let retry = 0;
    writeMgoCacheFile(path.join(env.authStatePath, 'login-rate.json'), (data) => {
        for (const [key, entry] of Object.entries(data)) {
            if (!entry || !Number.isInteger(entry.count) || !Number.isInteger(entry.expires))
                throw Error('Invalid rate limit entry');
            if (entry.expires <= now) delete data[key];
        }
        const limits = [
            ['account:' + hash(username.trim().toLowerCase()), 10],
            ['ip:' + hash(address), 100],
        ];
        for (const [key, limit] of limits)
            if (data[key]?.count >= limit) retry = Math.max(retry, data[key].expires - now);
        if (retry > 0) return data;
        if (Object.keys(data).length > 20000) throw Error('Rate limit capacity');
        for (const [key] of limits) {
            data[key] ??= { count: 0, expires: now + 300 };
            data[key].count++;
        }
        return data;
    });
    return retry;
}

module.exports = { consume };
