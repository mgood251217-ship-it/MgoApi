const multer = require('multer');
const os = require('node:os');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const storage = multer.diskStorage({
    destination: os.tmpdir(),
    filename: (req, file, done) =>
        done(null, 'mgo-center-' + crypto.randomBytes(16).toString('hex') + '.upload'),
});
const upload = multer({
    storage,
    limits: { files: 2, fields: 6, parts: 8, fieldSize: 1000000, fileSize: 100 * 1024 * 1024 },
}).fields([
    { name: 'video', maxCount: 1 },
    { name: 'thumbnail', maxCount: 1 },
]);
async function cleanup(req) {
    for (const file of Object.values(req.files ?? {}).flat())
        if (
            file.path &&
            path.resolve(path.dirname(file.path)) === path.resolve(os.tmpdir()) &&
            /^mgo-center-[a-f0-9]{32}\.upload$/.test(path.basename(file.path))
        )
            await fs.unlink(file.path).catch(() => {});
}
module.exports = (req, res, next) =>
    upload(req, res, (error) => {
        if (error) cleanup(req).then(() => next(error), next);
        else next();
    });
module.exports.cleanup = cleanup;
