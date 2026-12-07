-- Lampiran per order, bukan order_item. Tidak mengubah order lama.
CREATE TABLE IF NOT EXISTS mgo_drive_connection (id TINYINT PRIMARY KEY, refresh_token TEXT NULL, root_folder_id VARCHAR(128) CHARACTER SET ascii NULL, updated_at DATETIME NOT NULL) ENGINE=InnoDB;
INSERT IGNORE INTO mgo_drive_connection VALUES (1,NULL,NULL,NOW());
CREATE TABLE IF NOT EXISTS mgo_drive_oauth_states (id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY, expires_at BIGINT NOT NULL) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS order_maklun_files (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, order_id INT NOT NULL, user_id INT NOT NULL,
 drive_file_id VARCHAR(128) CHARACTER SET ascii NOT NULL UNIQUE, name VARCHAR(255) NOT NULL,
 mime_type VARCHAR(255) NOT NULL, size BIGINT UNSIGNED NOT NULL, upload_url TEXT NULL,
 ready TINYINT NOT NULL DEFAULT 0, created_at DATETIME NOT NULL,
 KEY idx_maklun_file_order(order_id,ready)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS order_maklun_drive_folders (order_id INT PRIMARY KEY, drive_folder_id VARCHAR(128) CHARACTER SET ascii NOT NULL) ENGINE=InnoDB;
