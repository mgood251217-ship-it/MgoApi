ALTER TABLE stores ADD PRIMARY KEY(store_id);
DROP TABLE orders;
CREATE TABLE orders(order_id INT PRIMARY KEY AUTO_INCREMENT,store_id INT,nomorator VARCHAR(10),customer_name VARCHAR(100),nomor VARCHAR(30),total DECIMAL(15,2),deadline DATETIME,user_id INT,system VARCHAR(10),date DATETIME);
ALTER TABLE users ADD initial VARCHAR(10) DEFAULT 'OP',ADD production_sections TEXT NULL;
INSERT INTO users VALUES(4,8,'PRODUKSI',0,'PR','INDOOR'),(5,8,'SETTING',0,'ST',NULL);
CREATE TABLE user_setting(user_id INT PRIMARY KEY,mode INT,preview_print INT,customer_limit INT);
INSERT INTO user_setting VALUES(1,0,0,0),(2,0,0,1),(4,0,0,0),(5,0,0,1);
CREATE TABLE nomorator_sessions(store_id INT,system VARCHAR(10),session INT,last_nomorator INT,UNIQUE(store_id,system,session));
INSERT INTO nomorator_sessions VALUES(8,'OFFLINE',1,100100);
CREATE TABLE projects(project_id INT PRIMARY KEY AUTO_INCREMENT,order_id INT,date DATETIME,status VARCHAR(100),process VARCHAR(255),user_id INT);
CREATE TABLE payment(payment_id INT PRIMARY KEY AUTO_INCREMENT,order_id INT,store_id INT,nominal DECIMAL(15,2),payment_method VARCHAR(10),date DATETIME,status VARCHAR(10));
CREATE TABLE note_orders(note_order_id INT PRIMARY KEY AUTO_INCREMENT,order_id INT,note TEXT,note_for VARCHAR(5),session INT DEFAULT 0);
CREATE TABLE diskon_order_items(id INT PRIMARY KEY AUTO_INCREMENT,order_id INT,product_id INT,diskon DECIMAL(15,2));
DELETE FROM order_items;
ALTER TABLE order_items MODIFY order_item_id INT AUTO_INCREMENT,MODIFY product_id INT NULL,MODIFY unit DECIMAL(15,2),MODIFY amount DECIMAL(15,2),ADD order_id INT,ADD judul TEXT,ADD maklun INT DEFAULT 0,ADD maklun_process VARCHAR(255) DEFAULT 'BELUM',ADD laser_product_id INT NULL;
INSERT INTO orders VALUES(101,8,'100001','TEST PELANGGAN','08111',65000,'2030-01-03 10:00:00',1,'OFFLINE','2030-01-02 10:00:00'),
(102,8,'200001','ONLINE CLIENT','08222',7000,'2030-01-03 11:00:00',2,'ONLINE','2030-01-02 11:00:00'),
(103,14,'100003','CABANG LAIN','08333',1000,'2030-01-03 10:00:00',3,'OFFLINE','2030-01-02 10:00:00'),
(104,8,'100004','ORDER KOSONG','08444',0,'2030-01-03 10:00:00',1,'OFFLINE','2030-01-02 12:00:00');
INSERT INTO order_items(order_item_id,store_id,order_id,product_id,judul,finishing,size,quantity,unit,amount,product_finishing_price_id,maklun) VALUES
(10,8,101,80,'FX250','100','0.6x1.6',1,65000,65000,1,14),
(11,8,102,212,'CASE','-','-',1,7000,7000,NULL,0),
(12,14,103,90,'LAIN','-','1x1',1,1000,1000,NULL,0),
(13,8,101,81,'ALBATROS','-','0.5x0.5',1,5000,5000,NULL,0);
INSERT INTO projects(order_id,date,status,process,user_id) VALUES(101,'2030-01-02 10:00:00','BELUM BAYAR','BELUM',1),(102,'2030-01-02 10:00:00','LUNAS','DIAMBIL',2);
INSERT INTO payment(order_id,store_id,nominal,payment_method,date,status) VALUES(101,8,10000,'CASH','2030-01-02 10:00:00','DP'),(102,8,7000,'TF','2030-01-02 10:00:00','LUNAS');
INSERT INTO note_orders(order_id,note,note_for,session) VALUES(101,'CATATAN AWAL','CTM',0),(101,'CATATAN OP','OP',0);
INSERT INTO diskon_order_items(order_id,product_id,diskon) VALUES(101,213,1000),(101,80,100);
INSERT INTO categories VALUES(400,8,'DTF'),(401,8,'DTF UV'),(402,8,'JASA'),(403,8,'AKRILIK'),(404,8,'SUBLIM');
INSERT INTO products(product_id,store_id,category_id,name,unit_type,price,stock,track_stock,finishing_ids) VALUES
(400,8,400,'DTF ROLL','M',10000,1000,1,'[]'),(401,8,401,'DTF UV','M2',12000,1000,1,'[]'),
(402,8,402,'SETTING','MENIT',1000,0,0,'[]'),(403,8,402,'POTONG AKRILIK','PCS',1000,0,0,'[]'),
(404,8,403,'PRINT UV','CM',100,1000,1,'[]'),(405,8,404,'BAHAN MILANO','PCS',50000,100,1,'[]'),
(406,8,404,'PRINT PRESS','M',12000,1000,1,'[]'),(407,8,210,'JERSEY','PCS',65000,100,1,'[]');
CREATE TABLE notification_types(id INT PRIMARY KEY,code VARCHAR(50));
CREATE TABLE store_notifications(id INT PRIMARY KEY AUTO_INCREMENT,notification_type_id INT,store_id INT,source_store_id INT,order_id INT,order_item_id INT,data TEXT,created_at DATETIME,read_at DATETIME NULL);
INSERT INTO notification_types VALUES(1,'MAKLUN_IN'),(2,'MAKLUN_PROCESS');
