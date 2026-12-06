CREATE TABLE users(user_id INT PRIMARY KEY,store_id INT,role VARCHAR(30),is_deleted INT DEFAULT 0);
INSERT INTO users VALUES(1,8,'ADMIN',0),(2,8,'USER',0),(3,14,'MANAGER',0);
CREATE TABLE user_setting(user_id INT PRIMARY KEY,mode INT DEFAULT NULL,preview_print INT DEFAULT NULL,customer_limit INT DEFAULT NULL);
INSERT INTO user_setting VALUES(1,0,1,5),(2,1,0,25);
