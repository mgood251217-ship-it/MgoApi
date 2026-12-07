const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');

const fields = [
    'user_id',
    'username',
    'name',
    'initial',
    'store_id',
    'role',
    'foto',
    'store_name',
    'store_address',
    'store_logo',
];
const cookieNames = [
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

function cookies(header = '') {
    const result = Object.create(null);
    for (const part of header.split(';')) {
        const index = part.indexOf('=');
        if (index < 0) continue;
        try {
            result[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1));
        } catch {
            /* malformed cookie */
        }
    }
    return result;
}
// openssl_encrypt PHP memakai passphrase dipotong/dipad NUL, bukan SHA-256.
function decrypt(value, secret) {
    if (typeof value !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(value))
        throw Error('Invalid PHP credential');
    const data = Buffer.from(value, 'base64'),
        key = Buffer.alloc(32);
    Buffer.from(secret).copy(key, 0, 0, 32);
    if (data.length < 32 || data.length % 16 !== 0) throw Error('Invalid PHP credential');
    const decipher = crypto.createDecipheriv('aes-256-cbc', key, data.subarray(0, 16));
    return Buffer.concat([decipher.update(data.subarray(16)), decipher.final()]).toString('utf8');
}

function fromCookies(values, secret) {
    if (!secret || !values.user_auth_sig) return null;
    const encrypted = {};
    fields.forEach((field, i) => {
        if (typeof values[cookieNames[i]] !== 'string') throw Error('Incomplete PHP credential');
        encrypted[field] = values[cookieNames[i]];
    });
    const key = crypto.createHmac('sha256', secret).update('mgo-auth-cookie-v1').digest();
    const signature = crypto
        .createHmac('sha256', key)
        .update(JSON.stringify(encrypted))
        .digest('hex');
    if (
        !/^[a-f0-9]{64}$/.test(values.user_auth_sig) ||
        !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(values.user_auth_sig))
    )
        throw Error('Invalid PHP signature');
    return Object.fromEntries(fields.map((field) => [field, decrypt(encrypted[field], secret)]));
}

function parseSession(buffer, serializer = 'php') {
    if (buffer.length > 1024 * 1024) throw Error('PHP session too large');
    let offset = 0;
    const readUntil = (char) => {
        const end = buffer.indexOf(char, offset);
        if (end < 0) throw Error('Invalid PHP session');
        const text = buffer.toString('utf8', offset, end);
        offset = end + 1;
        return text;
    };
    function value(depth = 0) {
        if (depth > 64) throw Error('Invalid PHP session');
        const type = String.fromCharCode(buffer[offset++]);
        if (type === 'N' && buffer[offset++] === 59) return null;
        if (buffer[offset++] !== 58) throw Error('Invalid PHP session');
        if (['i', 'd', 'b'].includes(type)) {
            const n = Number(readUntil(';'));
            if (!Number.isFinite(n)) throw Error('Invalid PHP session');
            return type === 'b' ? !!n : n;
        }
        if (type === 's') {
            const length = Number(readUntil(':'));
            if (
                !Number.isInteger(length) ||
                length < 0 ||
                length > buffer.length - offset - 3 ||
                buffer[offset++] !== 34
            )
                throw Error('Invalid PHP session');
            const text = buffer.toString('utf8', offset, offset + length);
            offset += length;
            if (buffer[offset++] !== 34 || buffer[offset++] !== 59)
                throw Error('Invalid PHP session');
            return text;
        }
        if (type === 'a') {
            const count = Number(readUntil(':'));
            if (!Number.isInteger(count) || count < 0 || count > 100000 || buffer[offset++] !== 123)
                throw Error('Invalid PHP session');
            const result = Object.create(null);
            for (let i = 0; i < count; i++) {
                const key = value(depth + 1);
                if (!['string', 'number'].includes(typeof key)) throw Error('Invalid PHP session');
                result[key] = value(depth + 1);
            }
            if (buffer[offset++] !== 125) throw Error('Invalid PHP session');
            return result;
        }
        throw Error('Unsupported PHP session type');
    }
    if (serializer === 'php_serialize') return value();
    if (serializer !== 'php') throw Error('Unsupported PHP session serializer');
    const session = Object.create(null);
    while (offset < buffer.length) {
        const key = readUntil('|');
        session[key] = value();
    }
    return session;
}

async function fromSession(values, secret, config) {
    if (!secret || !config.path) return null;
    const sid = values[config.cookieName || 'PHPSESSID'];
    if (!sid || !/^[a-zA-Z0-9,-]{16,128}$/.test(sid)) return null;
    const file = path.join(config.path, 'sess_' + sid);
    let stat;
    try {
        stat = await fs.lstat(file);
    } catch (e) {
        if (e.code === 'ENOENT') return null;
        throw e;
    }
    if (
        !stat.isFile() ||
        stat.isSymbolicLink() ||
        Date.now() - stat.mtimeMs > config.maxAge * 1000 ||
        stat.size > 1024 * 1024
    )
        return null;
    const session = parseSession(await fs.readFile(file), config.serializer);
    if (!session.user || fields.some((field) => typeof session.user[field] !== 'string'))
        return null;
    return Object.fromEntries(fields.map((field) => [field, decrypt(session.user[field], secret)]));
}

module.exports = { cookies, decrypt, fromCookies, fromSession, parseSession };
