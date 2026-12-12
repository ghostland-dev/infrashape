CREATE TABLE users (
  id INT,
  email VARCHAR(255)
);

CREATE TABLE orders (
  id INT PRIMARY KEY,
  user_id INT,
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE VIEW open_orders AS
SELECT * FROM orders;

CREATE USER app IDENTIFIED BY 's3cret';

GRANT ALL ON shop.* TO app;
