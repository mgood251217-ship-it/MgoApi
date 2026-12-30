CREATE TABLE IF NOT EXISTS products (
    product_id INT NOT NULL AUTO_INCREMENT,
    category_id INT DEFAULT NULL,
    name VARCHAR(50) NOT NULL,
    price DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    unit_type ENUM('PCS','M','CM','KG','MENIT','RIM','M2','CM2','~') NOT NULL DEFAULT 'PCS',
    store_id INT NOT NULL,
    stock DECIMAL(15,4) NOT NULL DEFAULT 0.0000,
    finishing_ids LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL DEFAULT ('[]') CHECK (JSON_VALID(finishing_ids)),
    track_stock TINYINT(1) NOT NULL DEFAULT 1,
    global_product_id INT DEFAULT NULL,
    PRIMARY KEY (product_id),
    KEY idx_products_store_category (store_id, category_id),
    KEY idx_products_global (global_product_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
