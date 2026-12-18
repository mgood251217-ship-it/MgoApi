const Model = require('../../models/center/Tutorial');
const Input = require('../../requests/center/OperationsRequest');
const Media = require('../../utils/centerMedia');
const transaction = require('../../utils/centerTransaction');
const asyncHandler = require('../../middleware/asyncHandler');
const { success } = require('../../utils/response');
const BusinessError = require('../../utils/BusinessError');
const cleanup = require('../../middleware/CenterTutorialUpload').cleanup;
function present(row) {
    return {
        ...row,
        video_url: row.video_filename ? Media.url('video/tutorials', row.video_filename) : null,
        thumbnail_url: row.thumbnail_filename
            ? Media.url('image/tutorials', row.thumbnail_filename)
            : null,
    };
}
const index = asyncHandler(async (req, res) =>
    success(
        res,
        (await transaction((db) => new Model(db).all(), true)).map(present)
    )
);
const find = asyncHandler(async (req, res) =>
    success(
        res,
        present(await transaction((db) => new Model(db).find(Input.id(req.params.id)), true))
    )
);
function save(editing) {
    return asyncHandler(async (req, res) => {
        let video = null,
            thumbnail = null,
            old = null,
            committed = false;
        try {
            const data = Input.tutorial(req.body),
                id = editing ? Input.id(req.params.id) : 0,
                file = req.files?.video?.[0],
                image = req.files?.thumbnail?.[0];
            if (file) {
                if (!image) throw new BusinessError('Thumbnail video belum tersedia.');
                video = await Media.video(file, 'video/tutorials');
            }
            if (image) thumbnail = await Media.image(image, 'image/tutorials');
            const saved = await transaction(async (db) => {
                const model = new Model(db);
                old = id ? await model.find(id, true) : null;
                return model.save(id, {
                    ...data,
                    video_filename: video ?? old?.video_filename ?? null,
                    thumbnail_filename: thumbnail ?? old?.thumbnail_filename ?? null,
                });
            });
            committed = true;
            if (video && old?.video_filename)
                await Media.remove('video/tutorials', old.video_filename);
            if (thumbnail && old?.thumbnail_filename)
                await Media.remove('image/tutorials', old.thumbnail_filename);
            return success(res, { id: saved });
        } finally {
            if (!committed) {
                await Media.remove('video/tutorials', video);
                await Media.remove('image/tutorials', thumbnail);
            }
            await cleanup(req);
        }
    });
}
const remove = asyncHandler(async (req, res) => {
    const old = await transaction(async (db) => {
        const model = new Model(db),
            id = Input.id(req.params.id),
            row = await model.find(id, true);
        await model.delete(id);
        return row;
    });
    await Media.remove('video/tutorials', old.video_filename);
    await Media.remove('image/tutorials', old.thumbnail_filename);
    return success(res);
});
module.exports = { index, find, create: save(false), update: save(true), delete: remove };
