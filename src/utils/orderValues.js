const crypto = require('crypto');
const env = require('../config/env');
const { moneyCents, moneyDecimal } = require('./money');

const number = (value) => (Number.isFinite(parseFloat(value)) ? parseFloat(value) : 0);

const integer = (value) => Math.trunc(number(value));

const round = (value, places = 2) =>
    places === 2
        ? Number(moneyDecimal(moneyCents(value) ?? 0n))
        : Number(Number(value).toFixed(places));

function dateTime(value = new Date()) {
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}(?:[ T]\d\d:\d\d(?::\d\d)?)?$/.test(value))
        value = new Date(
            value.replace(' ', 'T') +
                (value.length === 10 ? 'T00:00:00' : value.length === 16 ? ':00' : '') +
                '+07:00'
        );
    else if (!(value instanceof Date)) value = new Date(value);
    if (Number.isNaN(value.getTime())) value = new Date(0);
    const parts = Object.fromEntries(
        new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Jakarta',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hourCycle: 'h23',
        })
            .formatToParts(value)
            .map((p) => [p.type, p.value])
    );
    return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
}

function encrypt(value) {
    const key = Buffer.alloc(32);
    Buffer.from(env.encryptionKey || '').copy(key, 0, 0, 32);
    const iv = crypto.randomBytes(16),
        cipher = crypto.createCipheriv('aes-256-cbc', key, iv);
    return Buffer.concat([iv, cipher.update(String(value)), cipher.final()]).toString('base64');
}

const json = (value) => (typeof value === 'string' ? JSON.parse(value) : value);

const phpJson = (value) =>
    JSON.stringify(value)
        .replace(/\//g, '\\/')
        .replace(
            /[\u007f-\uffff]/g,
            (ch) => '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0')
        );

const key = (value) =>
    [
        ...new Set(
            String(value || '')
                .split(',')
                .map(integer)
                .filter((id) => id > 0)
        ),
    ]
        .sort((a, b) => a - b)
        .join(',');

module.exports = {
    number,
    integer,
    round,
    dateTime,
    encrypt,
    json,
    phpJson,
    key,
};
