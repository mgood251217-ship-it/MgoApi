// Test db_lokal, satu transaksi yang selalu ROLLBACK. File uji hanya di direktori sementara.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const dotenv = require('dotenv');
let pool, connection;
(async () => {
    dotenv.config({ path: process.env.ENV_PATH || path.resolve(__dirname, '../../.env') });
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mgo-center-operations-'));
    process.env.BASE_PATH_UPLOAD = directory;
    process.env.BASE_URL_UPLOAD = 'http://upload.test';
    const env = require('../src/config/env');
    assert(
        env.db.name === 'db_lokal' && ['localhost', '127.0.0.1', '::1'].includes(env.db.host),
        'Hanya db_lokal lokal.'
    );
    pool = require('../src/config/db');
    connection = await pool.getConnection();
    const db = { query: (sql, values) => connection.query({ sql, dateStrings: true }, values) };
    const [[administrator]] = await db.query(
            "SELECT administrator_id,access FROM administrator WHERE access='ALL' LIMIT 1"
        ),
        [[store]] = await db.query('SELECT store_id FROM stores ORDER BY store_id LIMIT 1');
    assert(administrator && store);
    const txPath = require.resolve('../src/utils/centerTransaction');
    require(txPath);
    const original = require.cache[txPath].exports;
    require.cache[txPath].exports = (work) => work(db);
    await connection.beginTransaction();
    let checks = 0;
    const sid = Number(store.store_id);
    const call = (file, method, body = {}, query = {}, params = {}, files = {}, photo = null) =>
        new Promise((resolve, reject) => {
            const timer = setTimeout(
                () => reject(Error('Batas 5 detik: ' + file + '.' + method)),
                5000
            );
            require('../src/controllers/center/' + file)[method](
                { administrator, centerStore: sid, body, query, params, files, file: photo },
                {
                    status() {
                        return this;
                    },
                    json(value) {
                        clearTimeout(timer);
                        checks++;
                        resolve(value.data);
                    },
                },
                (e) => {
                    clearTimeout(timer);
                    reject(e);
                }
            );
        });
    try {
        for (const file of [
            'ProductionController',
            'AnalysisController',
            'TutorialController',
            'ChecklistMasterController',
            'BranchCheckController',
        ])
            await call(file, 'index', {}, { store_id: String(sid) });
        await call('AnalysisController', 'receivables', {}, { store_id: String(sid) });
        await assert.rejects(
            call('ProductionController', 'index', {}, { start_date: '2026-02-30' }),
            /Tanggal/
        );
        const checklist = 'ChecklistMasterController',
            name = 'MGO OPS ' + Date.now();
        const t = await call(checklist, 'save', { name }, {}, { type: 'table' }),
            c = await call(checklist, 'save', { name, table_id: t.id }, {}, { type: 'category' }),
            g = await call(checklist, 'save', { name, category_id: c.id }, {}, { type: 'group' }),
            leaf = await call(
                checklist,
                'save',
                { name: name + ' LEAF', category_id: c.id },
                {},
                { type: 'group' }
            ),
            item = await call(checklist, 'save', { name, group_id: g.id }, {}, { type: 'item' });
        await call(checklist, 'save', { name: name + ' EDIT' }, {}, { type: 'item', id: item.id });
        const branch = 'BranchCheckController',
            date = '2098-01-02',
            items = [
                { kind: 'item', id: item.id, status: 'ok', notes: 'OK' },
                { kind: 'group', id: leaf.id, status: 'not_ok', notes: 'PERIKSA' },
            ];
        const check = await call(branch, 'save', { check_date: date, summary_note: 'TEST', items });
        const detail = await call(branch, 'index', {}, { store_id: String(sid), check_date: date });
        assert.equal(Number(detail.branch_check.total_items), 2);
        assert.equal(Number(detail.branch_check.total_not_ok), 1);
        await call(checklist, 'visibility', {
            entity_type: 'item',
            entity_id: item.id,
            store_ids: String(sid),
        });
        const hidden = await call(branch, 'index', {}, { store_id: String(sid), check_date: date });
        assert(
            !hidden.tables
                .find((row) => row.id === t.id)
                .categories[0].groups.some((row) => row.id === g.id)
        );
        await assert.rejects(
            call(branch, 'save', { check_date: date, items }),
            /Checklist tidak tersedia/
        );
        await call(checklist, 'visibility', {
            entity_type: 'item',
            entity_id: item.id,
            store_ids: '',
        });
        const png = await require('sharp')({
                create: { width: 3, height: 3, channels: 3, background: 'red' },
            })
                .png()
                .toBuffer(),
            image = { buffer: png, size: png.length, originalname: 'image.png' };
        const uploaded = await call(
            branch,
            'uploadPhoto',
            { branch_check_id: check.branch_check_id, kind: 'item', id: item.id },
            {},
            {},
            {},
            image
        );
        assert(uploaded.url.startsWith('http://upload.test/image/branch_check/'));
        await call(branch, 'deletePhoto', {}, {}, { id: uploaded.id });
        await assert.rejects(
            call(
                branch,
                'uploadPhoto',
                { branch_check_id: check.branch_check_id },
                {},
                {},
                {},
                { buffer: Buffer.from('not image'), size: 9, originalname: 'wrong.png' }
            ),
            /Foto/
        );
        const tutorials = 'TutorialController';
        const tutorial = await call(tutorials, 'create', {
            title: name,
            category: 'TEST',
            content: 'ISI TEST',
        });
        await call(
            tutorials,
            'update',
            { title: name + ' EDIT', category: 'TEST', content: 'ISI BARU' },
            {},
            { id: tutorial.id }
        );
        const found = await call(tutorials, 'find', {}, {}, { id: tutorial.id });
        assert.equal(found.content, 'ISI BARU');
        assert(found.updated_at);
        const video = Buffer.from([
                0, 0, 0, 20, 102, 116, 121, 112, 109, 112, 52, 50, 0, 0, 0, 0, 109, 112, 52, 50,
            ]),
            file = { buffer: video, size: video.length, originalname: 'test.mp4' };
        const withVideo = await call(
            tutorials,
            'create',
            { title: name + ' VIDEO', content: 'VIDEO' },
            {},
            {},
            { video: [file], thumbnail: [image] }
        );
        const saved = await call(tutorials, 'find', {}, {}, { id: withVideo.id });
        assert(saved.video_filename.endsWith('.mp4'));
        assert(saved.thumbnail_filename.endsWith('.png'));
        await fs.access(path.join(directory, 'video/tutorials', saved.video_filename));
        await assert.rejects(
            call(
                tutorials,
                'create',
                { title: name + ' FAIL', content: 'FAIL' },
                {},
                {},
                { video: [file] }
            ),
            /Thumbnail/
        );
        await call(tutorials, 'delete', {}, {}, { id: withVideo.id });
        await assert.rejects(
            fs.access(path.join(directory, 'video/tutorials', saved.video_filename))
        );
        await call(tutorials, 'delete', {}, {}, { id: tutorial.id });
        await call(checklist, 'delete', {}, {}, { type: 'table', id: t.id });
        const after = await call(checklist, 'index');
        assert(!after.tables.some((row) => row.id === t.id));
        console.log(
            'PASS: ' +
                checks +
                ' pemeriksaan tahap 6 lokal; laporan, checklist/visibilitas, pemeriksaan/foto cabang, tutorial dan file video/thumbnail.'
        );
    } finally {
        await connection.rollback();
        require.cache[txPath].exports = original;
        console.log('ROLLBACK: data uji dibatalkan. File uji berada di ' + directory);
    }
})()
    .catch((e) => {
        console.error(e.message);
        process.exitCode = 1;
    })
    .finally(async () => {
        if (connection) connection.release();
        if (pool) await pool.end();
    });
