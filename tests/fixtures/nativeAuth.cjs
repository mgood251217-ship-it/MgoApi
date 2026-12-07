const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

const sessionId = (user, store) =>
    crypto.createHash('sha256').update(`isolated-test:${user}:${store}`).digest('hex');

async function seed(db) {
    process.env.ABLY_API_KEY = '';
    if (
        !['MGO_PRODUCT_TEST', 'MGO_NOTIFICATION_TEST'].some((key) => process.env[key] === '1') ||
        process.env.DB_NAME !== 'mgo_product_test'
    )
        throw Error('Native auth fixture hanya untuk database uji terisolasi.');
    await db.query(await fs.readFile(path.join(__dirname, '../../migrations/auth.sql'), 'utf8'));
    const [users] = await db.query('SELECT user_id,store_id FROM users');
    for (const user of users) {
        await db.query(
            'REPLACE INTO mgo_auth_sessions(id,user_id,store_id,expires_at) VALUES(?,?,?,?)',
            [
                require('../../src/models/Auth').hash(sessionId(user.user_id, user.store_id)),
                user.user_id,
                user.store_id,
                Math.floor(Date.now() / 1000) + 3600,
            ]
        );
    }
}

const signToken = (payload) =>
    require('../../src/utils/jwt').signToken({
        ...payload,
        sid: sessionId(payload.user_id, payload.store_id),
    });

module.exports = { seed, signToken };
