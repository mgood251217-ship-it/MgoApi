const db = require('../config/db');

const MachineTrouble = {
    async list(storeId, machineId = null, connection = db) {
        const values = [storeId];
        let where = 'WHERE t.store_id = ?';
        if (machineId) {
            where += ' AND t.machine_id = ?';
            values.push(machineId);
        }
        const [rows] = await connection.query(
            `SELECT t.trouble_id,t.store_id,t.machine_id,DATE_FORMAT(t.occurred_at,'%Y-%m-%d %H:%i:%s') AS occurred_at,t.damage,t.repair,DATE_FORMAT(t.repair_date,'%Y-%m-%d') AS repair_date,t.notes,t.created_by,t.created_at,t.updated_at,m.name AS machine_name,m.type AS machine_type,s.name AS store_name FROM machine_troubles t JOIN machine m ON m.machine_id=t.machine_id AND m.store_id=t.store_id JOIN stores s ON s.store_id=t.store_id ${where} ORDER BY t.occurred_at DESC,t.trouble_id DESC`,
            values
        );
        if (!rows.length) return [];
        const ids = rows.map((row) => row.trouble_id);
        const [photos] = await connection.query(
            `SELECT photo_id,trouble_id,file_name,DATE_FORMAT(file_date,'%Y-%m-%d') AS file_date,created_at FROM machine_trouble_photos WHERE trouble_id IN (?) ORDER BY photo_id`,
            [ids]
        );
        const photosByTrouble = new Map();
        for (const photo of photos) {
            const group = photosByTrouble.get(Number(photo.trouble_id)) || [];
            group.push(photo);
            photosByTrouble.set(Number(photo.trouble_id), group);
        }
        return rows.map((row) => ({
            ...row,
            photos: photosByTrouble.get(Number(row.trouble_id)) || [],
        }));
    },

    async machine(machineId, storeId, connection = db) {
        const [[row]] = await connection.query(
            'SELECT machine_id,name,type FROM machine WHERE machine_id=? AND store_id=? LIMIT 1',
            [machineId, storeId]
        );
        return row || null;
    },

    async create(data, connection = db) {
        const [result] = await connection.query(
            'INSERT INTO machine_troubles (store_id,machine_id,occurred_at,damage,repair,repair_date,notes,created_by) VALUES (?,?,?,?,?,?,?,?)',
            [
                data.store_id,
                data.machine_id,
                data.occurred_at,
                data.damage,
                data.repair,
                data.repair_date,
                data.notes,
                data.created_by,
            ]
        );
        return result.insertId;
    },

    async update(data, connection = db) {
        const [result] = await connection.query(
            'UPDATE machine_troubles SET occurred_at=?,damage=?,repair=?,repair_date=?,notes=? WHERE trouble_id=? AND store_id=?',
            [
                data.occurred_at,
                data.damage,
                data.repair,
                data.repair_date,
                data.notes,
                data.trouble_id,
                data.store_id,
            ]
        );
        return result.affectedRows > 0;
    },

    async find(troubleId, storeId, connection = db) {
        const [[row]] = await connection.query(
            `SELECT t.trouble_id,t.store_id,t.machine_id,DATE_FORMAT(t.occurred_at,'%Y-%m-%d %H:%i:%s') AS occurred_at,t.damage,t.repair,DATE_FORMAT(t.repair_date,'%Y-%m-%d') AS repair_date,t.notes,t.created_by,t.created_at,t.updated_at,s.name AS store_name FROM machine_troubles t JOIN stores s ON s.store_id=t.store_id WHERE t.trouble_id=? AND t.store_id=? LIMIT 1`,
            [troubleId, storeId]
        );
        if (!row) return null;
        const [photos] = await connection.query(
            `SELECT photo_id,trouble_id,file_name,DATE_FORMAT(file_date,'%Y-%m-%d') AS file_date,created_at FROM machine_trouble_photos WHERE trouble_id=? ORDER BY photo_id`,
            [troubleId]
        );
        return { ...row, photos };
    },

    async addPhoto(troubleId, fileName, fileDate, connection = db) {
        const [result] = await connection.query(
            'INSERT INTO machine_trouble_photos (trouble_id,file_name,file_date) VALUES (?,?,?)',
            [troubleId, fileName, fileDate]
        );
        return result.insertId;
    },

    async deletePhoto(photoId, troubleId, storeId, connection = db) {
        const [result] = await connection.query(
            'DELETE p FROM machine_trouble_photos p JOIN machine_troubles t ON t.trouble_id=p.trouble_id WHERE p.photo_id=? AND p.trouble_id=? AND t.store_id=?',
            [photoId, troubleId, storeId]
        );
        return result.affectedRows > 0;
    },

    async deleteTrouble(troubleId, storeId, connection = db) {
        const [result] = await connection.query(
            'DELETE FROM machine_troubles WHERE trouble_id=? AND store_id=?',
            [troubleId, storeId]
        );
        return result.affectedRows > 0;
    },
};

module.exports = MachineTrouble;
