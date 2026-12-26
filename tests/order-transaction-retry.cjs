const assert = require('node:assert/strict');
const poolPath = require.resolve('../src/config/db');
let state, calls, settings;
const error = (code, errno) => Object.assign(new Error(code), { code, errno });
require.cache[poolPath] = {
    id: poolPath,
    filename: poolPath,
    loaded: true,
    exports: {
        getConnection: async () => {
            calls.connections++;
            return {
                beginTransaction: async function () {
                    calls.begins++;
                    if (settings.begin) throw settings.begin;
                    this.local = { ...state };
                },
                commit: async function () {
                    calls.commits++;
                    if (settings.commit) throw settings.commit;
                    state = { ...this.local };
                },
                rollback: async function () {
                    calls.rollbacks++;
                    if (settings.rollback) throw settings.rollback;
                },
                release() {
                    calls.releases++;
                },
                destroy() {
                    calls.destroyed++;
                },
            };
        },
    },
};
const transaction = require('../src/utils/retryTransaction');
function reset(options = {}) {
    state = { items: 0, stock: 10 };
    calls = {
        connections: 0,
        begins: 0,
        commits: 0,
        rollbacks: 0,
        releases: 0,
        destroyed: 0,
        work: 0,
    };
    settings = options;
}
async function work(connection) {
    calls.work++;
    connection.local.items++;
    connection.local.stock--;
    if (settings.fail && calls.work <= settings.times) throw settings.fail;
    return { items: connection.local.items, stock: connection.local.stock };
}
(async () => {
    reset({ fail: error('ER_CHECKREAD', 1020), times: 1 });
    assert.deepEqual(await transaction(work), { items: 1, stock: 9 });
    assert.equal(calls.work, 2);
    assert.equal(calls.rollbacks, 1);
    assert.equal(calls.commits, 1);
    assert.equal(calls.releases, 2);
    assert.deepEqual(state, { items: 1, stock: 9 });
    reset({ fail: error('ER_LOCK_DEADLOCK', 1213), times: 2 });
    await transaction(work);
    assert.equal(calls.work, 3);
    assert.equal(calls.commits, 1);
    reset({ fail: error('ER_CHECKREAD', 1020), times: 10 });
    await assert.rejects(transaction(work));
    assert.equal(calls.work, 3);
    assert.equal(calls.commits, 0);
    assert.deepEqual(state, { items: 0, stock: 10 });
    reset({ fail: error('ER_PARSE_ERROR', 1064), times: 10 });
    await assert.rejects(transaction(work));
    assert.equal(calls.work, 1);
    reset({ fail: new Error('validation'), times: 10 });
    await assert.rejects(transaction(work));
    assert.equal(calls.work, 1);
    reset({ commit: error('ER_CHECKREAD', 1020) });
    await assert.rejects(transaction(work));
    assert.equal(calls.connections, 1);
    assert.equal(calls.work, 1);
    reset({ commit: error('PROTOCOL_CONNECTION_LOST') });
    await assert.rejects(transaction(work));
    assert.equal(calls.connections, 1);
    reset({ begin: error('ER_CHECKREAD', 1020) });
    await assert.rejects(transaction(work));
    assert.equal(calls.work, 0);
    assert.equal(calls.connections, 1);
    reset({ fail: error('ER_CHECKREAD', 1020), times: 1, rollback: new Error('connection lost') });
    await assert.rejects(transaction(work));
    assert.equal(calls.connections, 1);
    assert.equal(calls.destroyed, 1);
    assert.equal(calls.releases, 0);
    const queries = [];
    const Payment = require('../src/models/Payment');
    const paymentConnection = {
        query: async (sql, values) => {
            queries.push({ sql, values });
            return [{ affectedRows: 1 }];
        },
    };
    await Payment.updateLastStatusPayment(101, 'LUNAS', paymentConnection);
    assert.deepEqual(queries[0].values, ['LUNAS', 101]);
    assert(!queries[0].sql.includes('SELECT'));
    assert(queries[0].sql.includes('ORDER BY date DESC,payment_id DESC LIMIT 1'));
    console.log(
        'PASS: transaction retry/rollback, bounded conflicts, no duplicate item/stock, no retry on commit/connection/validation failures, deterministic last payment SQL.'
    );
})().catch((e) => {
    console.error(e);
    process.exitCode = 1;
});
