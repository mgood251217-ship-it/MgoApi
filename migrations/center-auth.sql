-- Tambahan sesi API Center. Tidak mengubah sesi MgoApp atau sesi PHP yang berjalan.
CREATE TABLE IF NOT EXISTS mgo_center_sessions (
    id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
    administrator_id INT NOT NULL,
    password_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    expires_at BIGINT NOT NULL,
    KEY idx_center_admin (administrator_id),
    KEY idx_center_expiry (expires_at)
) ENGINE=InnoDB;
