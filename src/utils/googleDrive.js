const crypto = require('crypto');
const db = require('../config/db');
const env = require('../config/env');
const BusinessError = require('./BusinessError');
const { dateTime } = require('./orderValues');
const key = () => crypto.createHash('sha256').update(env.jwt.secret).digest();
function seal(text) {
    const iv = crypto.randomBytes(12),
        cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
    return Buffer.concat([iv, cipher.update(text), cipher.final(), cipher.getAuthTag()]).toString(
        'base64'
    );
}
function unseal(text) {
    const b = Buffer.from(text, 'base64'),
        cipher = crypto.createDecipheriv('aes-256-gcm', key(), b.subarray(0, 12));
    cipher.setAuthTag(b.subarray(-16));
    return Buffer.concat([cipher.update(b.subarray(12, -16)), cipher.final()]).toString();
}
const redirect = () =>
    process.env.GOOGLE_DRIVE_REDIRECT_URI || 'https://api.mgood.my.id/api/drive/callback';
function configured() {
    return !!(process.env.GOOGLE_DRIVE_CLIENT_ID && process.env.GOOGLE_DRIVE_CLIENT_SECRET);
}
async function token(refresh) {
    if (!configured())
        throw new BusinessError('Google Drive belum dikonfigurasi oleh administrator.');
    const response = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        body: new URLSearchParams({
            client_id: process.env.GOOGLE_DRIVE_CLIENT_ID,
            client_secret: process.env.GOOGLE_DRIVE_CLIENT_SECRET,
            ...refresh,
        }),
        signal: AbortSignal.timeout(15000),
    });
    const data = await response.json();
    if (!response.ok || !data.access_token)
        throw new BusinessError('Koneksi Google Drive perlu dihubungkan ulang oleh administrator.');
    return data;
}
let cached = null,
    refreshing = null;
async function accessToken() {
    if (cached && cached.expires > Date.now() + 60000) return cached.token;
    if (refreshing) return refreshing;
    refreshing = (async () => {
        const [[row]] = await db.query('SELECT refresh_token FROM mgo_drive_connection WHERE id=1');
        if (!row?.refresh_token)
            throw new BusinessError('Google Drive belum dihubungkan oleh administrator.');
        const data = await token({
            grant_type: 'refresh_token',
            refresh_token: unseal(row.refresh_token),
        });
        cached = {
            token: data.access_token,
            expires: Date.now() + Number(data.expires_in || 3600) * 1000,
        };
        return data.access_token;
    })();
    try {
        return await refreshing;
    } finally {
        refreshing = null;
    }
}
async function request(path, options = {}) {
    const response = await fetch('https://www.googleapis.com/' + path, {
        ...options,
        headers: { Authorization: 'Bearer ' + (await accessToken()), ...options.headers },
        signal: AbortSignal.timeout(options.stream ? 115000 : 20000),
    });
    if (!response.ok && response.status !== 404 && response.status !== 308)
        throw new BusinessError('Permintaan Google Drive gagal. Silakan coba lagi.');
    return response;
}
async function authorize() {
    if (!configured())
        throw new BusinessError(
            'Isi GOOGLE_DRIVE_CLIENT_ID dan GOOGLE_DRIVE_CLIENT_SECRET pada Express terlebih dahulu.'
        );
    const state = crypto.randomBytes(32).toString('hex');
    await db.query('DELETE FROM mgo_drive_oauth_states WHERE expires_at<?', [
        Math.floor(Date.now() / 1000),
    ]);
    await db.query('INSERT INTO mgo_drive_oauth_states VALUES (?,?)', [
        crypto.createHash('sha256').update(state).digest('hex'),
        Math.floor(Date.now() / 1000) + 600,
    ]);
    return (
        'https://accounts.google.com/o/oauth2/v2/auth?' +
        new URLSearchParams({
            client_id: process.env.GOOGLE_DRIVE_CLIENT_ID,
            redirect_uri: redirect(),
            response_type: 'code',
            scope: 'https://www.googleapis.com/auth/drive.file',
            access_type: 'offline',
            prompt: 'consent',
            state,
        })
    );
}
async function callback(state, code) {
    if (!/^[a-f0-9]{64}$/.test(state || ''))
        throw new BusinessError('Sesi koneksi Drive tidak valid.');
    const [result] = await db.query(
        'DELETE FROM mgo_drive_oauth_states WHERE id=? AND expires_at>?',
        [crypto.createHash('sha256').update(state).digest('hex'), Math.floor(Date.now() / 1000)]
    );
    if (result.affectedRows !== 1 || typeof code !== 'string')
        throw new BusinessError('Sesi koneksi Drive kedaluwarsa. Ulangi dari Center.');
    const data = await token({ grant_type: 'authorization_code', code, redirect_uri: redirect() });
    if (!data.refresh_token)
        throw new BusinessError('Izin offline Drive belum diberikan. Hubungkan ulang.');
    await db.query('UPDATE mgo_drive_connection SET refresh_token=?,updated_at=NOW() WHERE id=1', [
        seal(data.refresh_token),
    ]);
    cached = null;
}
const folderMimeType = 'application/vnd.google-apps.folder';
const driveQueryValue = (value) => String(value).replace(/['\\]/g, '\\$&');

async function findOrCreateFolder(parent, name, storeId) {
    const conditions = [
        `'${driveQueryValue(parent)}' in parents`,
        `name = '${driveQueryValue(name)}'`,
        `mimeType = '${folderMimeType}'`,
        'trashed = false',
    ];
    if (storeId)
        conditions.push(
            `appProperties has { key='mgo_store_id' and value='${driveQueryValue(storeId)}' }`
        );

    const params = new URLSearchParams({
        q: conditions.join(' and '),
        fields: 'nextPageToken,files(id)',
        orderBy: 'createdTime',
    });
    do {
        const response = await request('drive/v3/files?' + params);
        if (!response.ok) throw new BusinessError('Folder Maklun di Google Drive tidak dapat dibaca.');
        const { files, nextPageToken } = await response.json();
        if (files?.[0]?.id) return files[0].id;
        if (!nextPageToken) break;
        params.set('pageToken', nextPageToken);
    } while (true);

    const response = await request('drive/v3/files?fields=id', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            name,
            mimeType: folderMimeType,
            parents: [parent],
            ...(storeId ? { appProperties: { mgo_store_id: String(storeId) } } : {}),
        }),
    });
    if (!response.ok) throw new BusinessError('Folder Maklun di Google Drive tidak dapat dibuat.');
    const { id } = await response.json();
    if (!id) throw new BusinessError('Folder Maklun di Google Drive tidak dapat dibuat.');
    return id;
}

async function folder(storeId, storeName, now = new Date()) {
    const name = String(storeName ?? '').replace(/[\x00-\x1f/\\]/g, '-').trim() || `TOKO-${storeId}`;
    const dateParts = dateTime(now).slice(0, 10).split('-');
    await accessToken();
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();
        const [[root]] = await connection.query(
            'SELECT root_folder_id FROM mgo_drive_connection WHERE id=1 FOR UPDATE'
        );
        const rootId = await findOrCreateFolder('root', 'MGO_Maklun');
        if (root.root_folder_id !== rootId)
            await connection.query('UPDATE mgo_drive_connection SET root_folder_id=? WHERE id=1', [
                rootId,
            ]);
        let id = await findOrCreateFolder(rootId, name, storeId);
        for (const part of dateParts) id = await findOrCreateFolder(id, part);
        await connection.commit();
        return id;
    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
}
module.exports = { request, authorize, callback, configured, redirect, folder };
