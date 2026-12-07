const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

(async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mgo-native-cache-'));
    Object.assign(process.env, {
        NODE_ENV: 'production',
        BASE_PATH_UPLOAD: directory,
        ABLY_API_KEY: '',
        PHP_CACHE_HELPER: 'missing-helper.php',
        PHP_BINARY: 'missing-php-binary',
    });
    // Nilai environment lama tidak boleh mengaktifkan proses PHP lagi.
    const childProcess = require('node:child_process');
    childProcess.execFileSync = childProcess.execFile = () => {
        throw Error('Runtime mencoba menjalankan PHP');
    };
    const cache = require('../src/utils/cacheHelpers');
    cache.updateStoreCache(8, ['products', 'finishings']);
    cache.updateOrderTrigger(8, 101);
    let dataset = await cache.getStoreDataset(8);
    assert(dataset.products_updated_at > 0);
    assert.equal(dataset.products_updated_at, dataset.finishings_updated_at);
    assert(dataset.order_trigger['101'] > 0);
    const file = path.join(directory, 'temp/dataset/store_8.json');
    await fs.writeFile(file, '{"products_updated_at":2000000000}');

    const helper = path.resolve(__dirname, '../src/utils/cacheHelpers.js');
    const phpHelper = path.resolve(__dirname, '../../MgoAll/admin/functions/cacheHelpers.php');
    const php = process.env.MGO_PHP_BINARY || 'C:/xampp/php/php.exe';
    const nodeCode = `const cache=require(process.argv[1]); const worker=Number(process.argv[2]);
    for(let i=0;i<30;i++){cache.updateStoreCache(8,'shared');cache.updateOrderTrigger(8,1000+worker*100+i);}`;
    const phpCode = `require $argv[1]; $_ENV['BASE_PATH_UPLOAD']=$argv[2]; date_default_timezone_set('Asia/Jakarta');
    $worker=(int)$argv[3];for($i=0;$i<30;$i++){updateStoreCache(8,'shared',false);updateOrderTrigger(8,1000+$worker*100+$i);}`;
    function run(command, args) {
        return new Promise((resolve, reject) => {
            const child = spawn(command, args, {
                env: process.env,
                windowsHide: true,
                stdio: ['ignore', 'pipe', 'pipe'],
            });
            let output = '';
            child.stdout.on('data', (data) => {
                output += data;
            });
            child.stderr.on('data', (data) => {
                output += data;
            });
            child.on('error', reject);
            child.on('exit', (code) =>
                code === 0 ? resolve() : reject(Error(`${command}: ${code}\n${output}`))
            );
        });
    }
    const workers = [];
    for (let i = 0; i < 3; i++)
        workers.push(run(process.execPath, ['-e', nodeCode, helper, String(i)]));
    // PHP hanya digunakan oleh tes untuk mewakili Center, bukan dipanggil oleh Express.
    for (let i = 3; i < 6; i++)
        workers.push(run(php, ['-r', phpCode, '--', phpHelper, directory, String(i)]));
    let done = false;
    const complete = Promise.all(workers).finally(() => {
        done = true;
    });
    complete.catch(() => {});
    let reads = 0;
    while (!done) {
        const data = JSON.parse(await fs.readFile(file, 'utf8'));
        assert(data.products_updated_at === 2000000000);
        reads++;
        await new Promise((resolve) => setTimeout(resolve, 2));
    }
    await complete;
    dataset = await cache.getStoreDataset(8);
    assert.equal(dataset.shared_updated_at, 2000000180, 'Semua 180 penulisan harus tersimpan');
    assert.equal(
        Object.keys(dataset.order_trigger).length,
        181,
        'Semua trigger harus dipertahankan'
    );
    assert(
        !(await fs.readdir(path.dirname(file))).some(
            (name) => name.endsWith('.node-lock') || name.endsWith('.tmp')
        )
    );
    const orders = path.join(directory, 'temp/orders/store_8.json');
    await fs.writeFile(orders, '{"999":1}');
    const yesterday = new Date(Date.now() - 86400000);
    await fs.utimes(orders, yesterday, yesterday);
    cache.updateOrderTrigger(8, 202);
    assert.deepEqual(Object.keys((await cache.getStoreDataset(8)).order_trigger), ['202']);
    await fs.writeFile(file, '{corrupt');
    assert.deepEqual(await cache.getStoreDataset(14), []);
    cache.updateStoreCache(8, 'products');
    assert((await cache.getStoreDataset(8)).products_updated_at > 0);
    assert.throws(() => cache.updateStoreCache('../8', 'products'));
    assert.throws(() => cache.updateStoreCache(8, '../products'));
    console.log(
        `PASS: native cache tanpa PHP, 180 concurrent writes Node/Center, ${reads} pembacaan JSON atomik, trigger Jakarta, recovery JSON dan validasi path. Artifacts: ${directory}`
    );
})().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
