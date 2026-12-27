const Helpdesk = require('../../models/center/Helpdesk');
const Request = require('../../requests/center/HelpdeskRequest');
const transaction = require('../../utils/centerTransaction');

const BusinessError = require('../../utils/BusinessError');
const { success } = require('../../utils/response');
const Media = require('../../utils/centerMedia');

function update(field) {
    return async (req, res) => {
        const id = Request.id(req.params.id),
            value = Request[field](req.body);
        await transaction(async (db) => {
            if (!(await Helpdesk.lock(id))) {
                const error = new BusinessError('Tiket tidak ditemukan.');
                error.status = 404;
                throw error;
            }
            await Helpdesk[field](id, value, db);
        });
        return success(
            res,
            [],
            field === 'answer'
                ? 'Jawaban tiket berhasil diperbarui.'
                : 'Status tiket berhasil diperbarui.'
        );
    };
}
const HelpdeskController = {
    async index(req, res) {
        const tickets = await transaction((db) => Helpdesk.tickets(), true);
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
    },
    async answer(req, res, next) {
        return update('answer')(req, res, next);
    },
    async status(req, res, next) {
        return update('status')(req, res, next);
    },
};

module.exports = HelpdeskController;
