const jwt = require('jsonwebtoken');
const env = require('../config/env');

const pending = new Map();
let timer;

function settings() {
    const key = env.ably.key;
    if (!key) return null;
    const match = /^([^:\s]+):([^:\s]+)$/.exec(key);
    if (!match) throw Error('Format ABLY_API_KEY tidak valid.');
    return { key, name: match[1], secret: match[2] };
}

const channelName = (store) => `${env.ably.prefix}:${store}`;

function credentials(user) {
    const config = settings();
    if (!config) return { enabled: false };
    const channel = channelName(user.store_id),
        clientId = `mgo:user:${user.user_id}`;
    const token = jwt.sign(
        {
            'x-ably-capability': JSON.stringify({ [channel]: ['subscribe'] }),
            'x-ably-clientId': clientId,
        },
        config.secret,
        { algorithm: 'HS256', keyid: config.name, expiresIn: '15m' }
    );
    return { enabled: true, channel, clientId, token };
}

async function flush() {
    timer = null;
    const messages = [...pending.values()].map(({ store, version, event }) => ({
        channels: channelName(store),
        messages: { name: event, data: { store_id: Number(store), version } },
    }));
    pending.clear();
    try {
        const config = settings();
        if (!config || !messages.length) return;
        const response = await fetch('https://main.realtime.ably.net/messages?clientType=server', {
            method: 'POST',
            headers: {
                Authorization: 'Basic ' + Buffer.from(config.key).toString('base64'),
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(messages),
            signal: AbortSignal.timeout(1500),
        });
        await response.body?.cancel();
        if (![200, 201].includes(response.status))
            console.error('Ably publish: HTTP', response.status);
    } catch {
        console.error('Ably publish gagal; notifikasi tetap tersimpan.');
    }
}

function queueChange(store, version, event) {
    if (!env.ably.key) return;
    const key = `${event}:${store}`;
    pending.set(key, {
        store: String(store),
        event,
        version: Math.max(Number(version) || 0, pending.get(key)?.version || 0),
    });
    timer ??= setTimeout(flush, 50);
}

const publishChange = (store, version) => queueChange(store, version, 'changed');

const publishOrderChange = (store, version) => queueChange(store, version, 'orders_changed');

module.exports = { credentials, publishChange, publishOrderChange };
