const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');

const script = `
process.env.NODE_ENV = 'production';
process.env.CENTER_ORIGINS =
    'https://center.mgood.my.id,https://second-center.mgood.my.id';
process.env.CENTER_ORIGIN = 'https://legacy-center.mgood.my.id';
process.env.ALLOWED_ORIGINS = 'https://app.mgood.my.id';
const env = require('./src/config/env');
process.stdout.write(
    JSON.stringify({
        centerOrigins: env.centerOrigins,
        centerOrigin: env.centerOrigin,
        allowedOrigins: env.allowedOrigins,
    })
);
`;

const output = execFileSync(process.execPath, ['-e', script], {
    cwd: path.resolve(__dirname, '..'),
    encoding: 'utf8',
});
const result = JSON.parse(output);

assert.deepEqual(result.centerOrigins, [
    'https://center.mgood.my.id',
    'https://second-center.mgood.my.id',
]);
assert.equal(result.centerOrigin, 'https://center.mgood.my.id');
assert.ok(result.allowedOrigins.includes('https://center.mgood.my.id'));
assert.ok(result.allowedOrigins.includes('https://second-center.mgood.my.id'));
console.log('PASS: Center origin list supports two CORS origins.');
