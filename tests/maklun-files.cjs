const assert = require('node:assert/strict');
const dbPath = require.resolve('../src/config/db'),
    drivePath = require.resolve('../src/utils/googleDrive');
const rows = new Map(),
    driveFiles = new Map();
let nextId = 1,
    nextDriveId = 1,
    validFile = true;
require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: {
        query: async (options, args) => {
            const sql = typeof options === 'string' ? options : options.sql;
            if (sql.startsWith('SELECT o.order_id,o.store_id'))
                return [
                    [{ order_id: 101, store_id: 8, nomorator: '000101', store_name: 'MGO Uji' }],
                ];
            if (sql.startsWith('SELECT 1 FROM order_items'))
                return [Number(args[1]) === 14 ? [{ ok: 1 }] : []];
            if (sql.startsWith('SELECT id,name,mime_type')) {
                assert.equal(options.dateStrings, true);
                return [
                    Array.from(rows.values()).filter(
                        (row) => row.order_id === args[0] && (row.ready || args[1])
                    ),
                ];
            }
            if (sql.startsWith('SELECT * FROM order_maklun_files')) {
                const row = rows.get(args[0]);
                return [row?.order_id === args[1] ? [row] : []];
            }
            if (sql.startsWith('SELECT id,name,size,ready,upload_url')) {
                const [order, user, name, size] = args;
                const row = Array.from(rows.values()).findLast(
                    (entry) =>
                        entry.order_id === order &&
                        entry.user_id === user &&
                        entry.name === name &&
                        entry.size === size &&
                        !entry.ready &&
                        entry.upload_url
                );
                return [row ? [row] : []];
            }
            if (sql.startsWith('INSERT INTO order_maklun_files')) {
                const id = nextId++;
                rows.set(id, { id, ...args[0], ready: 0 });
                return [{ insertId: id }];
            }
            if (sql.startsWith('UPDATE order_maklun_files')) {
                const row = rows.get(args[0]);
                row.ready = 1;
                row.upload_url = null;
                return [{}];
            }
            if (sql.startsWith('DELETE FROM order_maklun_files')) {
                rows.delete(args[0]);
                return [{}];
            }
            throw Error('Unexpected SQL');
        },
    },
};
require.cache[drivePath] = {
    id: drivePath,
    filename: drivePath,
    loaded: true,
    exports: {
        folder: async (storeId, storeName, startedAt) => {
            assert.equal(storeId, 8);
            assert.equal(storeName, 'MGO Uji');
            assert(startedAt instanceof Date);
            return 'folder-maklun-day';
        },
        request: async (path, options) => {
            if (path.includes('generateIds'))
                return { json: async () => ({ ids: [`drive-file-${nextDriveId++}`] }) };
            if (path.startsWith('upload/') && options?.method === 'PUT')
                return { ok: false, status: 308, headers: new Headers({ range: 'bytes=0-511' }) };
            if (path.startsWith('upload/')) {
                const metadata = JSON.parse(options.body);
                assert.deepEqual(metadata.parents, ['folder-maklun-day']);
                assert.equal(metadata.appProperties.mgo_order, '101');
                driveFiles.set(metadata.id, metadata);
                return {
                    headers: new Headers({
                        location: `https://www.googleapis.com/upload/drive/v3/files?upload_id=${metadata.id}`,
                    }),
                };
            }
            if (options?.method === 'DELETE') return { ok: true };
            const id = path.split('/').at(-1).split('?')[0];
            return {
                ok: true,
                json: async () => ({
                    id,
                    size: validFile ? '1000' : '1',
                    appProperties: driveFiles.get(id).appProperties,
                }),
            };
        },
    },
};
const Model = require('../src/models/OrderMaklunFile'),
    Input = require('../src/requests/MaklunFileRequest'),
    Controller = require('../src/controllers/MaklunFileController');
async function invoke(method, store, body = {}, query = {}, user = 1) {
    return new Promise((resolve, reject) => {
        const req = {
            user: { store_id: store, user_id: user },
            body: { order_id: 101, ...body },
            query: { order_id: 101, ...query },
        };
        const res = {
            status() {
                return this;
            },
            json(value) {
                resolve(value);
            },
        };
        Controller[method](req, res, reject);
    });
}
(async () => {
    assert((await Model.access(101, 8, true)).can_upload);
    assert(!(await Model.access(101, 14)).can_upload);
    await assert.rejects(Model.access(101, 14, true), /cabang/);
    await assert.rejects(Model.access(101, 25), /cabang/);
    assert.throws(() => Input.id('1 OR 1=1'));
    assert.throws(() => Input.file({ name: '../file.pdf', size: 10 }));
    assert.throws(() => Input.file({ name: 'file.pdf', size: 501 * 1024 * 1024 }));
    const started = await invoke('start', 8, {
        name: 'file.pdf',
        size: 1000,
        mime_type: 'application/pdf',
    });
    assert.equal(started.data.id, 1);
    assert.equal((await invoke('progress', 8, { id: 1 })).data.offset, 512);
    assert(started.data.upload_url.startsWith('https://www.googleapis.com/'));
    await assert.rejects(invoke('start', 14, { name: 'file.pdf', size: 1000 }), /cabang/);
    assert.equal((await invoke('list', 14)).data.files.length, 0);
    assert.equal(
        (await invoke('start', 8, { name: 'file.pdf', size: 1000, upload_id: 1 })).data.id,
        1
    );
    await assert.rejects(
        invoke('start', 8, { name: 'other.pdf', size: 1000, upload_id: 1 }),
        /file asli/
    );
    const sameName = { name: 'file.pdf', size: 1000, upload_id: 1 };
    const second = await invoke('start', 8, sameName, {}, 2);
    assert.notEqual(second.data.id, started.data.id);
    assert.notEqual(second.data.upload_url, started.data.upload_url);
    assert.equal(rows.get(second.data.id).user_id, 2);
    assert.equal(rows.get(second.data.id).name, 'file.pdf');
    assert.deepEqual(
        Array.from(driveFiles.values(), (file) => file.name),
        ['file [ORDER-101-drive-file-1].pdf', 'file [ORDER-101-drive-file-2].pdf']
    );
    assert.deepEqual((await invoke('start', 8, sameName, {}, 2)).data, second.data);
    assert.deepEqual(
        (await invoke('start', 8, { ...sameName, upload_id: second.data.id })).data,
        started.data
    );
    assert.equal(rows.size, 2);

    const row = rows.get(started.data.id);
    validFile = false;
    await assert.rejects(invoke('complete', 8, { id: 1 }), /belum sesuai/);
    assert.equal(row.ready, 0);
    validFile = true;
    await invoke('complete', 8, { id: 1 });
    assert.equal(row.ready, 1);
    assert.equal(row.upload_url, null);
    assert.equal((await invoke('list', 14)).data.files.length, 1);
    await assert.rejects(invoke('remove', 14, { id: 1 }), /cabang/);
    await invoke('remove', 8, { id: 1 });
    assert(!rows.has(1));
    assert(rows.has(second.data.id));

    const timestamped = await Model.insert(
        {
            order_id: 101,
            user_id: 1,
            name: 'waktu.pdf',
            mime_type: 'application/pdf',
            size: 1000,
            drive_file_id: 'timestamp-test',
            upload_url: 'https://www.googleapis.com/upload/timestamp',
        },
        new Date('2026-12-07T17:00:00Z')
    );
    const timestampedFile = (await invoke('list', 8)).data.files.find(
        (file) => file.id === timestamped
    );
    assert.equal(timestampedFile.created_at, '2026-12-08 00:00:00');
    const Report = require('../src/controllers/MaklunReportController');
    let countCalls = 0;
    const report = new Report({
        getMaklunIn: async () => [{ order_id: 101 }, { order_id: 102 }],
        getMaklunOut: async () => [{ order_id: 101 }, { order_id: 101 }, { order_id: 103 }],
        getMaklunFinishingNames: async () => [],
        getMaklunFinishingPrices: async () => [],
        getMaklunFileCounts: async (ids) => {
            countCalls++;
            assert.deepEqual(ids, [101, 102, 103]);
            return [{ order_id: 101, file_count: '2', pending_count: '1' }];
        },
    });
    report.process = () => {};
    const summary = await report.getData(8, '2026-12-07', '2026-12-07');
    assert.equal(countCalls, 1);
    assert.equal(summary.maklunIn[0].maklun_file_count, 2);
    assert.equal(summary.maklunIn[0].maklun_pending_file_count, 0);
    assert.equal(summary.maklunOut[0].maklun_pending_file_count, 1);
    assert.equal(summary.maklunIn[1].maklun_file_count, 0);
    assert.equal(summary.maklunOut[2].maklun_file_count, 0);
    assert.equal(summary.maklunIn[0].maklun_can_upload, false);
    assert.equal(summary.maklunOut[0].maklun_can_upload, true);
    console.log(
        'PASS: maklun files access, source/destination scope, validation, upload/resume, completion verification and removal. No Google/database writes.'
    );
})().catch((e) => {
    console.error(e);
    process.exitCode = 1;
});
