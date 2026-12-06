ALTER TABLE expenditures ADD img TEXT NULL,ADD expenditure_category_id INT DEFAULT 0;
UPDATE expenditures SET date='{{TODAY}} 00:00:00';
UPDATE income SET date='{{TODAY}} 00:00:00';
UPDATE expenditures SET img='existing.png',expenditure_category_id=1 WHERE expenditure_id=1;
CREATE TABLE expenditure_categories(id INT PRIMARY KEY,name VARCHAR(100));
INSERT INTO expenditure_categories VALUES(1,'OPERASIONAL'),(2,'BAHAN');
INSERT INTO expenditures(store_id,nominal,information,date,expenditure_category_id) VALUES(8,100.20,'LAINNYA','{{TODAY}} 00:00:00',0),(8,20,'KATEGORI TERHAPUS','{{TODAY}} 00:00:00',999);
INSERT INTO finance(store_id,omset_offline,omset_online,saldo,transfer,expenditure,date) VALUES(8,11000.10,5000.20,10000.30,5000.20,370.40,'{{TODAY}}');
INSERT INTO transfers(transfer_id,store_id,order_id,img,date) VALUES(1,8,101,'existing.png','{{TODAY}} 10:00:00'),(2,14,103,'other.png','{{TODAY}} 10:00:00'),(3,8,104,'legacy.jpg','2020-01-02 10:00:00'),(4,8,104,'missing.png','2020-01-02 10:00:00');
ALTER TABLE orders ADD date DATETIME;
UPDATE orders SET date='{{TODAY}} 10:00:00';
CREATE TABLE products(product_id INT PRIMARY KEY,store_id INT,name VARCHAR(100),unit_type VARCHAR(10),track_stock INT);
INSERT INTO products VALUES(1,8,'FX250','M',1),(2,8,'BAHAN KG','KG',1),(3,8,'AKRILIK','CM',1),(4,8,'TANPA STOK','PCS',0),(5,8,'LAMA','~',0),(6,14,'TOKO LAIN','M',1);
CREATE TABLE order_items(order_item_id INT PRIMARY KEY,store_id INT,order_id INT,product_id INT NULL,judul TEXT,size TEXT,quantity INT,amount DECIMAL(15,2),finishing TEXT,tier_price_data TEXT);
INSERT INTO order_items VALUES(1,8,101,1,'FX250','0.5x2',2,32000,'-',NULL),(2,8,101,2,'BAHAN KG','1.25 KG',2,50000,'-',NULL),
(3,8,101,3,'AKRILIK','2x3',3,30000,'-',NULL),(4,8,101,4,'TANPA STOK','-',2,40000,'-',NULL),
(5,8,101,NULL,'LAMINASI','1x2',2,10000,'101','{"standalone_finishing":{"unit_type":"M"},"factor":2}'),
(6,14,103,6,'TOKO LAIN','1x1',1,99999,'-',NULL),
(7,8,103,1,'ORDER MILIK TOKO LAIN','1x1',100,99999,'-',NULL);
CREATE TABLE product_price_tiers(store_id INT,product_id INT,quantity_above DECIMAL(15,4),price DECIMAL(15,2));
