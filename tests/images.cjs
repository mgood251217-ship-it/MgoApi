const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const sharp = require('sharp');
const { compressImage } = require('../src/utils/imageHelpers');

(async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mgo-image-regression-'));
    for (const extension of ['jpg', 'jpeg', 'png', 'gif']) {
        const format = extension === 'jpg' ? 'jpeg' : extension;
        const source = sharp({
            create: { width: 2400, height: 1600, channels: 3, background: '#234567' },
        });
        const buffer = await source.toFormat(format).toBuffer();
        const filename = await compressImage(
            { originalname: 'sample.' + extension, size: buffer.length, buffer },
            directory
        );
        const output = await fs.readFile(path.join(directory, filename));
        const metadata = await sharp(output).metadata();
        assert.equal(metadata.format, format);
        assert(metadata.width <= 1200 && metadata.height <= 1200);
        assert(output.length <= 120 * 1024);
    }
    const buffer = await sharp(crypto.randomBytes(1600 * 900 * 3), {
        raw: { width: 1600, height: 900, channels: 3 },
    })
        .jpeg({ quality: 85 })
        .toBuffer();
    const noisy = await compressImage(
        { originalname: 'photo.jpg', size: buffer.length, buffer },
        directory
    );
    assert((await fs.stat(path.join(directory, noisy))).size <= 120 * 1024);
    await assert.rejects(
        compressImage({ originalname: 'fake.jpg', size: 4, buffer: Buffer.from('fake') }, directory)
    );
    await assert.rejects(
        compressImage({ originalname: 'large.jpg', size: 3 * 1024 * 1024, buffer }, directory)
    );
    console.log(
        'PASS: JPEG/PNG/GIF, resize 1200px, kompresi foto 120KB, penolakan file rusak/besar. Artifacts: ' +
            directory
    );
})().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
