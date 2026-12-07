const Model = require('../models/FailureReason');
const BusinessError = require('../utils/BusinessError');

const fields = {
    failure_design: 'design',
    failure_print: 'print',
    failure_finishing: 'finishing',
    failure_cause: 'cause',
};

class FailureReasonController {
    constructor(db) {
        this.model = new Model(db);
    }

    index() {
        return this.model.getAll();
    }

    async resolve(data) {
        const ids = [...data.failure_reason_ids];
        if ((await this.model.getByIds(ids)).length !== ids.length)
            throw new BusinessError('Pilihan alasan kegagalan tidak tersedia.');
        for (const [field, type] of Object.entries(fields)) {
            if (type === 'cause') continue;
            for (const value of String(data[field] || '').split(',')) {
                const name = value.trim().replace(/\s+/gu, ' ');
                if (!name) continue;
                if ([...name].length > 255 || /[\x00-\x1f\x7f]/.test(name))
                    throw new BusinessError(
                        'Nama alasan kegagalan tidak valid atau melebihi 255 karakter.'
                    );
                ids.push(await this.model.findOrCreate(type, name));
            }
        }
        return [...new Set(ids.map(Number))];
    }

    async attach(items) {
        const all = [];
        for (const item of items) {
            let ids;
            try {
                ids = JSON.parse(item.failure_reason_ids || '[]');
            } catch {}
            item.failure_reason_ids = Array.isArray(ids) ? ids : [];
            all.push(...item.failure_reason_ids);
        }
        const masters = new Map(
            (await this.model.getByIds([...new Set(all)])).map((row) => [
                Number(row.failure_reason_id),
                {
                    ...row,
                    failure_reason_id: Number(row.failure_reason_id),
                },
            ])
        );
        for (const item of items) {
            item.failure_reasons = item.failure_reason_ids
                .map((id) => masters.get(Number(id)))
                .filter(Boolean);
            item.failure_reason_ids = item.failure_reasons.map((row) => row.failure_reason_id);
            for (const [field, type] of Object.entries(fields))
                item[field] = item.failure_reasons
                    .filter((row) => row.type === type)
                    .map((row) => row.name)
                    .join(',');
        }
        return items;
    }
}

module.exports = FailureReasonController;
