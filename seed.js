// Creates the admin + demo users (with bcrypt hashes) and a few demo orders.
// Run once after importing schema.sql:  npm run seed
require('dotenv').config();
const bcrypt = require('bcryptjs');
const db = require('./config/db');

async function ensureUser(name, email, password, role, address, phone) {
  const [rows] = await db.query('SELECT id FROM users WHERE email = ?', [email]);
  if (rows.length) return rows[0].id;
  const hash = await bcrypt.hash(password, 10);
  const [r] = await db.query(
    'INSERT INTO users (name, email, password, address, phone, role) VALUES (?, ?, ?, ?, ?, ?)',
    [name, email, hash, address, phone, role]
  );
  return r.insertId;
}

(async () => {
  try {
    await ensureUser('Store Admin', 'admin@shopzone.com', 'Admin@123', 'admin', 'Al Khobar, Saudi Arabia', '0500000000');
    const demoId = await ensureUser('Demo Customer', 'user@shopzone.com', 'User@1234', 'user', 'Al Khobar, Saudi Arabia', '0555555555');

    const [[{ c }]] = await db.query('SELECT COUNT(*) AS c FROM orders');
    if (c === 0) {
      // product-id groups that were "bought together" (used by the 'customers also bought' feature)
      const baskets = [[1, 5], [1, 3, 5], [1, 2], [2, 3], [6, 7], [6, 9], [15, 17], [16, 15], [10, 11, 12], [18, 19]];
      for (const basket of baskets) {
        const [prods] = await db.query('SELECT id, name, price FROM products WHERE id IN (?)', [basket]);
        const subtotal = prods.reduce((s, p) => s + Number(p.price), 0);
        const shipping = subtotal >= 300 ? 0 : 15;
        const [o] = await db.query(
          `INSERT INTO orders (user_id, subtotal, discount, shipping, total, shipping_address, phone, payment_method, status)
           VALUES (?, ?, 0, ?, ?, 'Al Khobar, Saudi Arabia', '0555555555', 'cod', 'delivered')`,
          [demoId, subtotal, shipping, subtotal + shipping]
        );
        for (const p of prods) {
          await db.query('INSERT INTO order_items (order_id, product_id, product_name, price, quantity) VALUES (?, ?, ?, ?, 1)', [o.insertId, p.id, p.name, p.price]);
        }
      }
    }
    console.log('Seed complete.');
    console.log('Admin : admin@shopzone.com / Admin@123');
    console.log('User  : user@shopzone.com  / User@1234');
  } catch (e) {
    console.error('Seed failed:', e.message);
    console.error('Did you import schema.sql first (npm run setup-db) and fill in DB_PASS in .env?');
    process.exitCode = 1;
  } finally {
    process.exit();
  }
})();
