const fs = require('node:fs/promises');
const path = require('node:path');
const { success, error } = require('../utils/response');
const versionPath = path.join(__dirname, '../config/version.json');

const AppVersionController = {
    async index(req, res) {
        res.set('Cache-Control', 'no-store');
        let data;
        try {
            data = JSON.parse(await fs.readFile(versionPath, 'utf8'));
        } catch (cause) {
            if (['ENOENT', 'ENOTDIR'].includes(cause.code))
                return error(res, 'Version info tidak ditemukan.', 404, []);
            if (cause instanceof SyntaxError)
                return error(res, 'Format version.json tidak valid.', 500, []);
            throw cause;
        }
        if (!data || typeof data !== 'object' || !Object.keys(data).length)
            return error(res, 'Format version.json tidak valid.', 500, []);
        return success(res, data, 'OK');
    },
};

module.exports = AppVersionController;
