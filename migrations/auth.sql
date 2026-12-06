-- Jalankan pada database MGO bersama sebelum mengaktifkan Auth Express.
-- Tabel tambahan; tidak mengubah tabel/data aplikasi PHP lama.
CREATE TABLE IF NOT EXISTS mgo_auth_sessions (
  id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  user_id INT NOT NULL,
  store_id INT NOT NULL,
  administrator_id INT NULL,
  expires_at BIGINT NOT NULL,
  KEY idx_auth_expiry (expires_at)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS desktop_login_tickets (
  id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  administrator_id INT NOT NULL,
  store_id INT NOT NULL,
  user_id INT NOT NULL,
  type VARCHAR(10) NOT NULL,
  expires_at BIGINT NOT NULL,
  KEY idx_ticket_expiry (expires_at)
) ENGINE=InnoDB;
