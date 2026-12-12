-- ShopZone database schema + sample data
-- Run:  mysql -u root -p < schema.sql
CREATE DATABASE IF NOT EXISTS shopzone CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE shopzone;

SET FOREIGN_KEY_CHECKS = 0;
DROP TABLE IF EXISTS reviews, order_items, orders, cart_items, coupons, product_images, products, categories, users;
SET FOREIGN_KEY_CHECKS = 1;

CREATE TABLE users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(150) NOT NULL UNIQUE,
  password VARCHAR(255) NOT NULL,          -- bcrypt hash, never plain text
  address VARCHAR(255) NOT NULL,
  phone VARCHAR(20) NOT NULL,
  role ENUM('user','admin') NOT NULL DEFAULT 'user',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE categories (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(60) NOT NULL UNIQUE
);

CREATE TABLE products (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  description TEXT NOT NULL,
  price DECIMAL(10,2) NOT NULL,
  stock INT NOT NULL DEFAULT 0,
  image VARCHAR(255) NOT NULL DEFAULT '/images/placeholder.svg',
  category_id INT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_products_category FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL,
  INDEX idx_products_name (name)
);

CREATE TABLE product_images (
  id INT AUTO_INCREMENT PRIMARY KEY,
  product_id INT NOT NULL,
  image_url VARCHAR(255) NOT NULL,
  CONSTRAINT fk_pimg_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
);

CREATE TABLE cart_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  product_id INT NOT NULL,
  quantity INT NOT NULL DEFAULT 1,
  UNIQUE KEY uq_cart (user_id, product_id),
  CONSTRAINT fk_cart_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_cart_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
);

CREATE TABLE coupons (
  id INT AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(30) NOT NULL UNIQUE,
  discount_percent INT NOT NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,
  expires_at DATE NULL
);

CREATE TABLE orders (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  subtotal DECIMAL(10,2) NOT NULL,
  discount DECIMAL(10,2) NOT NULL DEFAULT 0,
  shipping DECIMAL(10,2) NOT NULL DEFAULT 0,
  total DECIMAL(10,2) NOT NULL,
  coupon_code VARCHAR(30) NULL,
  shipping_address VARCHAR(255) NOT NULL,
  phone VARCHAR(20) NOT NULL,
  payment_method VARCHAR(30) NOT NULL DEFAULT 'cod',
  status ENUM('pending','processing','shipped','delivered','cancelled') NOT NULL DEFAULT 'pending',
  fraud_flag TINYINT(1) NOT NULL DEFAULT 0,
  fraud_reason VARCHAR(255) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_orders_user FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE order_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  order_id INT NOT NULL,
  product_id INT NULL,
  product_name VARCHAR(150) NOT NULL,       -- snapshot, survives product deletion
  price DECIMAL(10,2) NOT NULL,             -- price at purchase time
  quantity INT NOT NULL,
  CONSTRAINT fk_oi_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  CONSTRAINT fk_oi_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL
);

CREATE TABLE reviews (
  id INT AUTO_INCREMENT PRIMARY KEY,
  product_id INT NOT NULL,
  user_id INT NOT NULL,
  rating TINYINT NOT NULL,
  comment TEXT NOT NULL,
  sentiment ENUM('positive','neutral','negative') NOT NULL DEFAULT 'neutral',
  sentiment_score INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_review (product_id, user_id),
  CONSTRAINT fk_rev_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  CONSTRAINT fk_rev_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- ---------- Sample data ----------
INSERT INTO categories (name) VALUES ('Electronics'), ('Fashion'), ('Home & Kitchen'), ('Books'), ('Sports');

INSERT INTO products (name, description, price, stock, category_id) VALUES
('Wireless Bluetooth Headphones', 'Over-ear wireless headphones with active noise cancelling, deep bass and up to 30 hours of battery life.', 249.00, 40, 1),
('Smart Watch Series 5', 'Fitness smart watch with heart-rate monitor, GPS, sleep tracking and a bright AMOLED display.', 399.00, 25, 1),
('Portable Power Bank 20000mAh', 'Fast-charging power bank with two USB ports and a USB-C port. Charges a phone up to five times.', 99.00, 80, 1),
('Mechanical Gaming Keyboard', 'RGB backlit mechanical keyboard with blue switches, anti-ghosting keys and a detachable cable.', 179.00, 30, 1),
('Wireless Optical Mouse', 'Ergonomic wireless mouse with adjustable DPI, silent clicks and a 12-month battery.', 59.00, 100, 1),
('Classic Cotton T-Shirt', 'Soft 100% cotton crew-neck t-shirt. Comfortable fit, available for everyday wear.', 45.00, 150, 2),
('Slim Fit Denim Jeans', 'Stretch denim jeans with a modern slim fit and reinforced stitching for long-lasting wear.', 139.00, 60, 2),
('Leather Wallet', 'Genuine leather bifold wallet with RFID protection, six card slots and a coin pocket.', 79.00, 70, 2),
('Running Sneakers', 'Lightweight breathable running shoes with cushioned soles and a non-slip grip.', 229.00, 45, 2),
('Stainless Steel Water Bottle', 'Double-wall insulated bottle that keeps drinks cold for 24 hours or hot for 12 hours. 750 ml.', 55.00, 120, 3),
('Non-Stick Cookware Set', 'Seven-piece non-stick cookware set with heat-resistant handles. Suitable for all stovetops.', 299.00, 20, 3),
('Electric Kettle 1.7L', 'Fast-boil stainless steel electric kettle with auto shut-off and boil-dry protection.', 85.00, 55, 3),
('Aroma Coffee Maker', 'Programmable drip coffee maker with a reusable filter and a 12-cup glass carafe.', 159.00, 35, 3),
('LED Desk Lamp', 'Dimmable LED desk lamp with three colour modes, USB charging port and a flexible neck.', 69.00, 65, 3),
('Clean Code (Paperback)', 'A handbook of agile software craftsmanship that teaches how to write readable, maintainable code.', 95.00, 40, 4),
('Atomic Habits (Paperback)', 'A practical guide to building good habits and breaking bad ones, with simple proven strategies.', 65.00, 90, 4),
('The Pragmatic Programmer', 'Classic book of practical tips for software developers, from beginner to master.', 110.00, 30, 4),
('Yoga Mat Non-Slip', 'Extra thick 6mm non-slip yoga mat with a carrying strap. Ideal for yoga, pilates and stretching.', 75.00, 85, 5),
('Adjustable Dumbbell Set', 'Adjustable dumbbells from 2 to 20 kg with a quick-lock system. Perfect for home workouts.', 349.00, 15, 5),
('Football (Size 5)', 'Durable size 5 football with a stitched surface and excellent grip for training and matches.', 89.00, 50, 5);

-- Product images: files in public/images/products/ named p<product id>-1.jpg, -2.jpg, -3.jpg
UPDATE products SET image = CONCAT('/images/products/p', id, '-1.jpg') WHERE id > 0;
INSERT INTO product_images (product_id, image_url) SELECT id, CONCAT('/images/products/p', id, '-2.jpg') FROM products;
INSERT INTO product_images (product_id, image_url) SELECT id, CONCAT('/images/products/p', id, '-3.jpg') FROM products;

INSERT INTO coupons (code, discount_percent, active, expires_at) VALUES
('WELCOME10', 10, 1, NULL),
('SAVE20', 20, 1, NULL),
('LOYAL5', 5, 1, NULL);

-- Admin and demo users + demo orders are created by:  npm run seed
