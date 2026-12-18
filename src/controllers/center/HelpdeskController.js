const Model = require('../../models/center/Helpdesk');
const Request = require('../../requests/center/HelpdeskRequest');
const transaction = require('../../utils/centerTransaction');
const asyncHandler = require('../../middleware/asyncHandler');
const BusinessError = require('../../utils/BusinessError');
const { success } = require('../../utils/response');
const Media = require('../../utils/centerMedia');

const index = asyncHandler(async (req, res) => {
    const tickets = await transaction((db) => new Model(db).tickets(), true);
    return success(
        res,
        tickets.map((ticket) => ({
            ...ticket,
            picture_url:
                ticket.picture && ticket.picture !== '0'
                    ? Media.url('image/help_center', ticket.picture)
                    : null,
        }))
    );
});
function update(field) {
    return asyncHandler(async (req, res) => {
        const id = Request.id(req.params.id),
            value = Request[field](req.body);
        await transaction(async (db) => {
            const model = new Model(db);
            if (!(await model.lock(id))) {
                const error = new BusinessError('Tiket tidak ditemukan.');
                error.status = 404;
                throw error;
            }
            await model[field](id, value);
        });
        return success(
            res,
            [],
            field === 'answer'
                ? 'Jawaban tiket berhasil diperbarui.'
                : 'Status tiket berhasil diperbarui.'
        );
    });
}
module.exports = { index, answer: update('answer'), status: update('status') };
