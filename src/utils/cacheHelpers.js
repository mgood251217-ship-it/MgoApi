const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const env = require('../config/env');
const { publishChange, publishOrderChange } = require('./notificationRealtime');

const datasetDir = path.join(env.uploadPath, 'temp/dataset');
const ordersDir = path.join(env.uploadPath, 'temp/orders');

const nowUnix = () => Math.floor(Date.now() / 1000);

const storeKey = (value) => {
    const text = String(value);
    if (!/^[1-9][0-9]*$/.test(text)) throw Error('Toko cache tidak valid.');
    return text;
};

function readJsonSafe(file) {
    try {
        const value = JSON.parse(fs.readFileSync(file, 'utf8'));
        return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    } catch (e) {
        if (e.code === 'ENOENT' || e instanceof SyntaxError) return {};
        throw e;
    }
}

function writeMgoCacheFile(file, update) {
    fs.mkdirSync(path.dirname(file), {
        recursive: true,
    });
    // Protokol kunci yang sama dengan Center; JSON diganti secara atomik.
    const lock = file + '.node-lock';
    let descriptor;
    const deadline = Date.now() + 5000;
    while (descriptor === undefined) {
        try {
            descriptor = fs.openSync(lock, 'wx');
            fs.writeFileSync(descriptor, String(process.pid));
        } catch (e) {
            if (!['EEXIST', 'EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e;
            try {
                const pid = Number(fs.readFileSync(lock, 'utf8'));
                if (pid > 0) {
                    try {
                        process.kill(pid, 0);
                    } catch (err) {
                        if (err.code === 'ESRCH') {
                            fs.unlinkSync(lock);
                            continue;
                        }
                    }
                }
            } catch (err) {
                if (err.code === 'ENOENT') continue;
            }
            if (Date.now() > deadline) throw Error('File cache sedang digunakan.');
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
        }
    }
    const temporary = file + '.' + crypto.randomUUID() + '.tmp';
    try {
        const modified = fs.existsSync(file) ? fs.statSync(file).mtime : new Date();
        const data = update(readJsonSafe(file), modified);
        fs.writeFileSync(temporary, JSON.stringify(data));
        // Windows dapat menahan handle pembaca sebentar saat rename.
        const renameDeadline = Date.now() + 1000;
        for (;;) {
            try {
                fs.renameSync(temporary, file);
                break;
            } catch (error) {
                if (
                    !['EPERM', 'EACCES', 'EBUSY'].includes(error.code) ||
                    Date.now() >= renameDeadline
                )
                    throw error;
                Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
            }
        }
    } finally {
        if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
        fs.closeSync(descriptor);
        const unlockDeadline = Date.now() + 1000;
        for (;;) {
            try {
                fs.unlinkSync(lock);
                break;
            } catch (error) {
                if (error.code === 'ENOENT') break;
                if (
                    !['EPERM', 'EACCES', 'EBUSY'].includes(error.code) ||
                    Date.now() >= unlockDeadline
                )
                    throw error;
                Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
            }
        }
    }
}

function updateStoreCache(storeId, module) {
    const store = storeKey(storeId),
        modules = [...new Set(Array.isArray(module) ? module : [module])];
    if (!modules.length) return;
    if (modules.some((name) => typeof name !== 'string' || !/^[a-z_]+$/.test(name)))
        throw Error('Modul cache tidak valid.');
    let notificationVersion, orderVersion;
    writeMgoCacheFile(path.join(datasetDir, `store_${store}.json`), (data) => {
        let version = nowUnix();
        for (const [key, value] of Object.entries(data))
            if (key.endsWith('_updated_at') && Number.isFinite(Number(value)))
                version = Math.max(version, Number(value) + 1);
        for (const name of modules) data[name + '_updated_at'] = version;
        notificationVersion = data.notifications_updated_at;
        orderVersion = data.orders_updated_at;
        return data;
    });
    if (modules.includes('notifications')) publishChange(store, notificationVersion);
    if (modules.includes('orders')) publishOrderChange(store, orderVersion);
}

const dateJakarta = (date) =>
    new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Jakarta',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(date);

function updateOrderTrigger(storeId, orderId) {
    const store = storeKey(storeId),
        order = storeKey(orderId);
    let version;
    writeMgoCacheFile(path.join(ordersDir, `store_${store}.json`), (data, modified) => {
        if (dateJakarta(modified) !== dateJakarta(new Date())) data = {};
        data[order] = Math.max(nowUnix(), Number(data[order] || 0) + 1);
        version = data[order];
        for (const [key, value] of Object.entries(data))
            if (Number(value) < nowUnix() - 86400) delete data[key];
        return data;
    });
    publishOrderChange(store, version);
}

async function readDatasetFile(file) {
    try {
        const value = JSON.parse(await fs.promises.readFile(file, 'utf8'));
        return value && typeof value === 'object' ? value : [];
    } catch (error) {
        if (
            ['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM', 'EISDIR'].includes(error.code) ||
            error instanceof SyntaxError
        )
            return [];
        throw error;
    }
}

async function getStoreDataset(storeId) {
    const store = storeKey(storeId),
        datasetFile = path.join(datasetDir, `store_${store}.json`),
        orderFile = path.join(ordersDir, `store_${store}.json`);
    const [dataset, orders] = await Promise.all([
        readDatasetFile(datasetFile),
        readDatasetFile(orderFile),
    ]);
    let data = dataset;
    if (Object.keys(orders).length) {
        data = {
            ...data,
            order_trigger: orders,
        };
    }
    return Object.keys(data).length ? data : [];
}

function sendMgoNotificationHeaders(res, storeId, dataset = null) {
    if (res.headersSent || !storeId) return;
    const data = dataset ?? readJsonSafe(path.join(datasetDir, `store_${storeKey(storeId)}.json`));
    res.set('X-MGO-Store-ID', String(storeId));
    const value =
        typeof data.notifications_updated_at === 'boolean'
            ? Number(data.notifications_updated_at)
            : parseFloat(data.notifications_updated_at);
    res.set(
        'X-MGO-Notifications-Version',
        String(Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0)
    );
}

module.exports = {
    updateStoreCache,
    updateOrderTrigger,
    getStoreDataset,
    writeMgoCacheFile,
    sendMgoNotificationHeaders,
};
