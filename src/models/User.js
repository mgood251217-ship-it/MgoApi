const db = require('../config/db');
const { hashPassword } = require('../utils/password');

const Schema = require('./Schema');

async function hasProductionSections(schema = new Schema(db)) {
  return schema.has('users', 'production_sections');
}

async function getProductionSettings(id, storeId, schema = new Schema(db)) {
  const field = await hasProductionSections(schema) ? 'production_sections' : 'NULL AS production_sections';
  const [[row]] = await db.query(`SELECT user_id,role,picture,${field} FROM users WHERE user_id=? AND store_id=? AND is_deleted=0`, [id, storeId]);
  return row || null;
}

async function updateUser(data, schema = new Schema(db)) {
  const fields = ['name=?', 'username=?', 'role=?', 'initial=?', 'picture=?'];
  const values = [data.name, data.username, data.role, data.initial, data.picture];
  if (data.password && data.password !== '0') {
    fields.push('password=?'); values.push(await hashPassword(data.password));
  }
  if (data.production_sections != null && await hasProductionSections(schema)) {
    fields.push('production_sections=?'); values.push(data.production_sections);
  }
  const [result] = await db.query(`UPDATE users SET ${fields.join(',')} WHERE user_id=? AND store_id=? AND is_deleted=0`, [...values, data.id, data.store_id]);
  return result.affectedRows > 0;
}

async function getUsersInitial(storeId, connection = db) {
  const [rows] = await connection.query(
    'SELECT user_id, initial FROM users WHERE store_id = ? AND is_deleted = 0',
    [storeId]
  );

  const users = {};
  rows.forEach((u) => {
    users[u.user_id] = u.initial;
  });

  return rows.length ? users : null;
}

async function getOneValue(id, column) {
  const allowedColumns = ['name', 'username', 'role', 'initial', 'picture'];

  if (!allowedColumns.includes(column)) {
    return '';
  }

  const [rows] = await db.query(`SELECT \`${column}\` FROM users WHERE user_id = ?`, [id]);
  return rows[0] ? rows[0][column] : '';
}

async function getUsersByStoreId(storeId, schema = new Schema(db)) {
  const field = await hasProductionSections(schema) ? 'production_sections' : 'NULL AS production_sections';
  const [rows] = await db.query(`SELECT user_id,name,username,role,initial,picture,store_id,${field} FROM users WHERE store_id=? AND is_deleted=0`, [storeId]);
  return rows;
}

async function getUserByUsername(username) {
  const [rows] = await db.query(
    'SELECT user_id, username, name, store_id, initial, role, picture FROM users WHERE LOWER(username) = ? AND is_deleted = 0',
    [username]
  );
  return rows[0] || null;
}

async function getUserAuthData(username) {
  const [rows] = await db.query(
    'SELECT password, store_id FROM users WHERE LOWER(username) = ? AND is_deleted = 0',
    [username]
  );
  return rows[0] || null;
}

async function checkUser(username) {
  const [rows] = await db.query(
    'SELECT 1 FROM users WHERE username = ? AND is_deleted = 0',
    [username]
  );
  return rows.length > 0;
}

async function checkValidOperator(userId, storeId) {
  const [rows] = await db.query(
    'SELECT user_id FROM users WHERE user_id = ? AND store_id = ? AND is_deleted = 0',
    [userId, storeId]
  );
  return rows.length > 0;
}

async function checkDuplicateUser(data) {
  const [rows] = await db.query(
    'SELECT 1 FROM users WHERE username = ? AND user_id != ?',
    [data.username, data.id]
  );
  return rows.length > 0;
}

async function getUserMode(userId) {
  const [rows] = await db.query('SELECT mode FROM user_setting WHERE user_id = ?', [userId]);
  return rows[0] ? Number(rows[0].mode) : 0;
}

async function createHelp(data) {
  const [result] = await db.query(
    'INSERT INTO help_center (user_id, category, subject, detail, status, datetime) VALUES (?, ?, ?, ?, ?, ?)',
    [data.user_id, data.category, data.subject, data.detail, data.status, data.datetime]
  );
  return result.affectedRows > 0;
}

async function updateHelpStatus(id, status) {
  const [result] = await db.query('UPDATE help_center SET status = ? WHERE id = ?', [status, id]);
  return result.affectedRows > 0;
}

async function getHelps(userId) {
  const [rows] = await db.query('SELECT * FROM help_center WHERE user_id = ?', [userId]);
  return rows;
}

module.exports = {
  hasProductionSections,
  getProductionSettings,
  updateUser,
  getUsersInitial,
  getOneValue,
  getUsersByStoreId,
  getUserByUsername,
  getUserAuthData,
  getUserMode,
  checkUser,
  checkValidOperator,
  checkDuplicateUser,
  createHelp,
  updateHelpStatus,
  getHelps,
};
