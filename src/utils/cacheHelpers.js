const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {
  execFileSync
} = require('child_process');
const env = require('../config/env');
const {publishChange} = require('./notificationRealtime');
const datasetDir = path.join(env.uploadPath, 'temp/dataset');
const ordersDir = path.join(env.uploadPath, 'temp/orders');
const nowUnix = () => Math.floor(Date.now() / 1000);
const storeKey = value => {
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
    recursive: true
  });
  const lock = file + '.node-lock';
  let descriptor;
  const deadline = Date.now() + 5000;
  while (descriptor === undefined) {
    try {
      descriptor = fs.openSync(lock, 'wx');
      fs.writeFileSync(descriptor, String(process.pid));
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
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
    fs.renameSync(temporary, file);
  } finally {
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
    fs.closeSync(descriptor);
    fs.unlinkSync(lock);
  }
}
function updateStoreCache(storeId, module) {
  const store = storeKey(storeId),
    modules = [...new Set(Array.isArray(module) ? module : [module])];
  if (!modules.length) return;
  if (modules.some(name => typeof name !== 'string' || !/^[a-z_]+$/.test(name))) throw Error('Modul cache tidak valid.');
  // Saat PHP dan Node menulis dataset yang sama, pakai flock milik PHP selama transisi.
  // Setelah seluruh penulis beralih ke Node, helper native di bawah tidak membutuhkan PHP.
  if (process.env.PHP_CACHE_HELPER) {
    execFileSync(process.env.PHP_BINARY || 'php', ['-r', 'require $argv[1]; $_ENV["BASE_PATH_UPLOAD"]=$argv[2]; updateStoreCache((int)$argv[3],json_decode($argv[4],true,512,JSON_THROW_ON_ERROR),false);', '--', process.env.PHP_CACHE_HELPER, env.uploadPath, store, JSON.stringify(modules)], {
      windowsHide: true,
      timeout: 10000,
      stdio: 'pipe'
    });
    if (modules.includes('notifications')) publishChange(store,readJsonSafe(path.join(datasetDir, `store_${store}.json`)).notifications_updated_at);
    return;
  }
  let notificationVersion;
  writeMgoCacheFile(path.join(datasetDir, `store_${store}.json`), data => {
    let version = nowUnix();
    for (const [key, value] of Object.entries(data)) if (key.endsWith('_updated_at') && Number.isFinite(Number(value))) version = Math.max(version, Number(value) + 1);
    for (const name of modules) data[name + '_updated_at'] = version;
    notificationVersion = data.notifications_updated_at;
    return data;
  });
  if (modules.includes('notifications')) publishChange(store,notificationVersion);
}
const dateJakarta = date => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jakarta',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
}).format(date);
function updateOrderTrigger(storeId, orderId) {
  const store = storeKey(storeId),
    order = storeKey(orderId);
  if (process.env.PHP_CACHE_HELPER) {
    execFileSync(process.env.PHP_BINARY || 'php', ['-r', 'date_default_timezone_set("Asia/Jakarta"); require $argv[1]; $_ENV["BASE_PATH_UPLOAD"]=$argv[2]; updateOrderTrigger((int)$argv[3],(int)$argv[4]);', '--', process.env.PHP_CACHE_HELPER, env.uploadPath, store, order], {
      windowsHide: true,
      timeout: 10000,
      stdio: 'pipe'
    });
    return;
  }
  writeMgoCacheFile(path.join(ordersDir, `store_${store}.json`), (data, modified) => {
    if (dateJakarta(modified) !== dateJakarta(new Date())) data = {};
    data[order] = Math.max(nowUnix(), Number(data[order] || 0) + 1);
    for (const [key, value] of Object.entries(data)) if (Number(value) < nowUnix() - 86400) delete data[key];
    return data;
  });
}
async function readDatasetFile(file) {
  try {
    const value = JSON.parse(await fs.promises.readFile(file, 'utf8'));
    return value && typeof value === 'object' ? value : [];
  } catch (error) {
    if (['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM', 'EISDIR'].includes(error.code) || error instanceof SyntaxError) return [];
    throw error;
  }
}
async function getStoreDataset(storeId) {
  const store = storeKey(storeId),
    datasetFile = path.join(datasetDir, `store_${store}.json`),
    orderFile = path.join(ordersDir, `store_${store}.json`);
  // Penulis PHP memakai flock dan menulis langsung; baca dengan LOCK_SH selama transisi.
  if (process.env.PHP_CACHE_HELPER) {
    const code = `function readCache($path) { if (!is_file($path) || !is_readable($path)) return []; $file=@fopen($path,'r'); if (!$file) return []; try { if (!flock($file,LOCK_SH)) return []; $data=json_decode(stream_get_contents($file),true); return is_array($data)?$data:[]; } finally { flock($file,LOCK_UN); fclose($file); } } $data=readCache($argv[1]); $orders=readCache($argv[2]); if($orders)$data['order_trigger']=$orders; echo json_encode($data,JSON_THROW_ON_ERROR);`;
    const exec = require('util').promisify(require('child_process').execFile);
    const result = await exec(process.env.PHP_BINARY || 'php', ['-r', code, '--', datasetFile, orderFile], {
      windowsHide: true,
      timeout: 10000,
      maxBuffer: 8 * 1024 * 1024
    });
    return JSON.parse(result.stdout);
  }
  const [dataset, orders] = await Promise.all([readDatasetFile(datasetFile), readDatasetFile(orderFile)]);
  let data = dataset;
  if (Object.keys(orders).length) {
    data = {
      ...data,
      order_trigger: orders
    };
  }
  return Object.keys(data).length ? data : [];
}
function sendMgoNotificationHeaders(res, storeId, dataset = null) {
  if (res.headersSent || !storeId) return;
  const data = dataset ?? readJsonSafe(path.join(datasetDir, `store_${storeKey(storeId)}.json`));
  res.set('X-MGO-Store-ID', String(storeId));
  const value = typeof data.notifications_updated_at === 'boolean' ? Number(data.notifications_updated_at) : parseFloat(data.notifications_updated_at);
  res.set('X-MGO-Notifications-Version', String(Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0));
}
module.exports = {
  updateStoreCache,
  updateOrderTrigger,
  getStoreDataset,
  writeMgoCacheFile,
  sendMgoNotificationHeaders
};
