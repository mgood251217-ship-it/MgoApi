CREATE TABLE users(user_id INT PRIMARY KEY,username VARCHAR(100),password VARCHAR(255),name VARCHAR(100),store_id INT,initial VARCHAR(10),role VARCHAR(30),picture TEXT,is_deleted INT DEFAULT 0,production_sections TEXT);
INSERT INTO users VALUES(1,'admin','{{HASH}}','ADMIN TEST',8,'AD','ADMIN','',0,NULL),(2,'operator','{{HASH}}','OPERATOR TEST',8,'OP','PRODUKSI','foto.png',0,'INDOOR'),(3,'inactive','{{HASH}}','HAPUS',8,'H','USER','',1,NULL);
CREATE TABLE stores(store_id INT PRIMARY KEY,name VARCHAR(100),logo TEXT,email VARCHAR(100),address TEXT,administrator VARCHAR(100),owner_id INT);
INSERT INTO stores VALUES(8,'CABANG','','test@example.test','ALAMAT','TEAM',1),(14,'LAIN','','lain@example.test','LAIN','TEAM',1);
CREATE TABLE administrator(administrator_id INT PRIMARY KEY,access VARCHAR(100));
INSERT INTO administrator VALUES(11,'ALL');
CREATE TABLE login_activity(id INT PRIMARY KEY AUTO_INCREMENT,user_id INT,store_id INT,address VARCHAR(100),date DATETIME,source VARCHAR(30),administrator_id INT NULL);
