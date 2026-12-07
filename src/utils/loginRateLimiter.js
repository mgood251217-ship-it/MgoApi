const path = require('path');
const net = require('net');
const crypto = require('crypto');
const env = require('../config/env');
const { writeMgoCacheFile } = require('../utils/cacheHelpers');

const hash = (value) => crypto.createHash('sha256').update(value).digest('hex');

function consumeBuckets(limits, now = Math.floor(Date.now() / 1000)) {
    let retry = 0;
    writeMgoCacheFile(path.join(env.authStatePath, 'login-rate.json'), (data) => {
        for (const [key, entry] of Object.entries(data)) {
            if (!entry || !Number.isInteger(entry.count) || !Number.isInteger(entry.expires))
                throw Error('Invalid rate limit entry');
            if (entry.expires <= now) delete data[key];
        }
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

function address(req) {
    const value = String(req.ip || req.socket.remoteAddress || '').replace(/^::ffff:/, '');
    return net.isIP(value) ? value : 'UNKNOWN';
}

const accountBucket = (username) => ['account:' + hash(username.trim().toLowerCase()), 10];
const ipBucket = (address) => ['ip:' + hash(address), 100];
const consume = (username, address, now) =>
    consumeBuckets([accountBucket(username), ipBucket(address)], now);
const consumeIp = (address, now) => consumeBuckets([ipBucket(address)], now);
const consumeAccount = (username, now) => consumeBuckets([accountBucket(username)], now);

module.exports = { consume, consumeIp, consumeAccount, address };
