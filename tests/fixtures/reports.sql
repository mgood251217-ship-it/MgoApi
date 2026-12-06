ALTER TABLE users ADD name VARCHAR(100),ADD initial VARCHAR(10);
UPDATE users SET name=CONCAT('USER ',user_id),initial=CONCAT('U',user_id);
ALTER TABLE orders ADD nomorator VARCHAR(10),ADD customer_name VARCHAR(100),ADD nomor VARCHAR(30),ADD deadline DATETIME,ADD user_id INT;
UPDATE orders SET nomorator=CONCAT('000',order_id),customer_name=CONCAT('CUSTOMER ',order_id),nomor='08123',deadline='{{TODAY}} 17:00:00',user_id=IF(store_id=8,1,3);
UPDATE orders SET customer_name='' WHERE order_id=104;
UPDATE orders SET customer_name='__proto__' WHERE order_id=105;
ALTER TABLE products ADD category_id INT DEFAULT 1,ADD price DECIMAL(15,2) DEFAULT 10000,ADD global_product_id INT NULL;
CREATE TABLE categories(category_id INT PRIMARY KEY,store_id INT,name VARCHAR(100));
INSERT INTO categories VALUES(1,8,'INDOOR'),(2,8,'SUBLIM'),(3,8,'AKRILIK'),(4,8,'JASA'),(5,8,'DTF'),(6,8,'DTF UV'),(7,8,'TEKSTIL'),(8,14,'LAIN');
UPDATE products SET category_id=CASE product_id WHEN 2 THEN 2 WHEN 3 THEN 3 WHEN 6 THEN 8 ELSE 1 END,global_product_id=product_id;
INSERT INTO products VALUES(7,8,'SETTING','MENIT',0,4,1000,7),(8,8,'DTF ROLL','M',1,5,12000,8),(9,8,'DTF UV','M2',1,6,12000,9),(10,8,'MILANO','PCS',1,7,65000,10),(11,8,'BAHAN LAMA','PCS',1,2,50000,11),(12,8,'POTONG AKRILIK','~',0,4,1000,12),(13,8,'SETTING LAMA','PCS',0,4,1000,13);
ALTER TABLE order_items ADD unit DECIMAL(15,2) DEFAULT 10000,ADD product_variant_id INT NULL,ADD product_variant_data TEXT NULL,ADD laser_product_id INT NULL,ADD maklun INT DEFAULT 0,ADD maklun_process VARCHAR(255) DEFAULT 'BELUM';
CREATE TABLE product_variants(id INT PRIMARY KEY,product_id INT,store_id INT,options_json TEXT,price DECIMAL(15,2),global_variant_id INT);
INSERT INTO product_variants VALUES(1,10,8,'{"BAHAN":"MILANO","PILIHAN":"ATASAN"}',65000,1),(2,10,8,'{"INVALID":[]}',70000,2),(3,10,14,'{"CABANG":"SALAH"}',90000,3);
CREATE TABLE product_variant_components(id INT PRIMARY KEY,variant_id INT,name VARCHAR(100),quantity DECIMAL(15,4));
CREATE TABLE global_products(id INT PRIMARY KEY,name VARCHAR(100),maklun_price DECIMAL(15,2));
INSERT INTO global_products VALUES(1,'FX250',10000),(2,'BAHAN KG',20000),(3,'AKRILIK',100),(4,'LAIN',0),(7,'SETTING',500),(8,'DTF',7000),(9,'DTF UV',8000),(10,'MILANO',40000),(11,'BAHAN LAMA',30000),(12,'POTONG AKRILIK',1000),(13,'SETTING',1000);
CREATE TABLE global_product_variants(id INT PRIMARY KEY,global_product_id INT,maklun_price DECIMAL(15,2) NULL);
INSERT INTO global_product_variants VALUES(1,10,35000),(2,10,NULL),(3,10,99999);
CREATE TABLE finishings(finishing_id INT PRIMARY KEY,store_id INT,name VARCHAR(100),unit_type VARCHAR(10),global_finishing_id INT);
INSERT INTO finishings VALUES(101,8,'LAMINASI','M',1),(102,8,'JAHIT','PCS',2),(103,8,'POTONG','CM',3),(104,8,'GRATIS','~',NULL),(105,14,'LAIN','PCS',4);
CREATE TABLE global_finishings(id INT PRIMARY KEY,name VARCHAR(100),maklun_price DECIMAL(15,2),failed_price DECIMAL(15,2));
INSERT INTO global_finishings VALUES(1,'LAMINASI',1000,100),(2,'JAHIT',2000,500),(3,'POTONG',500,0),(4,'LAIN',3000,0);
UPDATE order_items SET finishing='101, 102',maklun=14,laser_product_id=2 WHERE order_item_id=1;
INSERT INTO order_items(order_item_id,store_id,order_id,product_id,judul,size,quantity,amount,finishing,maklun,product_variant_id) VALUES
(10,8,101,10,'MILANO','XL',2,150000,'102',14,1),(11,8,101,10,'MILANO TANPA VARIAN','L',1,65000,'-',14,NULL),
(12,14,103,10,'MASUK','2XL',3,150000,'102,999',8,1),
(13,8,101,7,'SETTING','1 Jam 15 Menit',1,75000,'-',14,NULL),
(14,8,101,8,'DTF','2x0.58',2,24000,'101',14,NULL),
(15,8,101,9,'DTF UV','3x0.58',2,36000,'-',14,NULL),
(16,8,101,3,'AKRILIK','2x3',1,10000,'103',14,NULL),
(17,8,101,11,'BAHAN LAMA','1.25 KG',2,50000,'-',14,NULL),
(18,8,101,12,'POTONG AKRILIK','15 Menit',1,15000,'-',14,NULL),
(19,8,101,10,'VARIAN RUSAK','5XL',1,65000,'-',14,2),
(20,8,101,10,'VARIAN HILANG','XL',1,65000,'-',14,999),
(21,8,101,NULL,'FINISHING SAJA','2 M',2,10000,'101,102',14,NULL),
(22,8,101,NULL,'FINISHING LUAS','2x3',1,10000,'101,103,104',14,NULL),
(23,8,101,2,'BAHAN KG','1.25 KG',2,50000,'-',14,NULL),
(24,8,101,10,'VARIAN TOKO SALAH','XL',1,65000,'-',14,3),
(25,8,101,999,'PRODUK HILANG','1x1',1,10000,'-',14,NULL),
(26,8,101,13,'SETTING PCS','60 Menit',1,10000,'-',14,NULL);
CREATE TABLE note_orders(id INT PRIMARY KEY,order_id INT,note TEXT,note_for VARCHAR(5));
INSERT INTO note_orders VALUES(1,101,'CATATAN OP','OP'),(2,101,'CATATAN KONSUMEN','CTM'),(3,103,'CATATAN LAIN','OP');
INSERT INTO payment(order_id,store_id,nominal,payment_method,status,date) VALUES('101',8,5000.10,'TF','LUNAS','{{TODAY}} 16:00:00'),('104',8,1000,'CASH','DP','{{PREVIOUS}} 10:00:00'),('104',8,9000.20,'TF','LUNAS','{{TODAY}} 01:00:00'),('101,104',8,2000.20,'CASH','DP','{{TODAY}} 12:00:00');
UPDATE orders SET date='{{PREVIOUS}} 10:00:00' WHERE order_id=104;
CREATE TABLE administrator(administrator_id INT PRIMARY KEY,name VARCHAR(100));
INSERT INTO administrator VALUES(1,'ADMIN CENTER');
CREATE TABLE deleted_orders(deleted_order_id INT PRIMARY KEY,order_id INT,store_id INT,customer_name VARCHAR(100),nomorator VARCHAR(10),nomor VARCHAR(30),total DECIMAL(15,2),deleted_at DATETIME,deleted_by INT);
INSERT INTO deleted_orders VALUES(1,201,8,'HAPUS','000201','081',50000,'{{TODAY}} 09:00:00',1),(2,202,8,'TANPA ITEM','000202','082',0,'{{TODAY}} 10:00:00',NULL),(3,203,14,'LAIN','000203','083',10000,'{{TODAY}} 10:00:00',1);
CREATE TABLE deleted_order_items(deleted_order_item_id INT PRIMARY KEY,order_item_id INT,order_id INT,product_id INT,judul TEXT,finishing TEXT,size TEXT,quantity INT,unit DECIMAL(15,2),amount DECIMAL(15,2));
INSERT INTO deleted_order_items VALUES(1,2011,201,1,'FX250','101','1x2',1,20000,20000),(2,2012,201,2,'BAHAN','102','1 KG',1,30000,30000),(3,2031,203,6,'LAIN','-','-',1,10000,10000);

INSERT INTO finishings VALUES(106,8,'LAMINASI HURUF KECIL',' m ',1);
INSERT INTO order_items(order_item_id,store_id,order_id,product_id,judul,size,quantity,amount,finishing,maklun) VALUES(27,8,101,NULL,'PANJANG LAMA','2 M',1,20000,'106',14),(28,8,101,10,'UKURAN LAIN','constructor',1,10000,'-',14);
