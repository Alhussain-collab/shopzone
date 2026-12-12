const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const { body, validationResult } = require('express-validator');
const db = require('../config/db');
const wrap = require('../middleware/wrap');
const clean = require('../utils/clean');
const { requireAdmin } = require('../middleware/auth');

const router = express.Router();
router.use(requireAdmin); // role-based access: admin only for everything below
router.use((req, res, next) => { res.locals.adminPath = req.originalUrl; next(); });

const STATUSES = ['pending', 'processing', 'shipped', 'delivered', 'cancelled'];

// ---------- Image upload (multer) ----------
const UPLOAD_DIR = path.join(__dirname, '..', 'public', 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' };
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, UPLOAD_DIR),
    filename: (req, file, cb) => cb(null, Date.now() + '-' + crypto.randomBytes(6).toString('hex') + EXT[file.mimetype])
  }),
  limits: { fileSize: 2 * 1024 * 1024, files: 5 },
  fileFilter: (req, file, cb) => (EXT[file.mimetype] ? cb(null, true) : cb(new Error('Only JPG, PNG, WEBP or GIF images are allowed')))
});
const handleUpload = (req, res, next) =>
  upload.array('images', 5)(req, res, (err) => {
    if (err) {
      req.flash('error', err.message);
      return res.redirect('back');
    }
    next();
  });

const productRules = [
  body('name').customSanitizer(clean).isLength({ min: 2, max: 150 }).withMessage('Name must be 2-150 characters'),
  body('description').customSanitizer(clean).isLength({ min: 10, max: 2000 }).withMessage('Description must be 10-2000 characters'),
  body('price').isFloat({ min: 0.01, max: 1000000 }).withMessage('Enter a valid price'),
  body('stock').isInt({ min: 0, max: 100000 }).withMessage('Stock must be a whole number'),
  body('category_id').isInt({ min: 1 }).withMessage('Choose a category'),
  body('image_url').optional({ checkFalsy: true }).isURL({ protocols: ['http', 'https'], require_protocol: true }).withMessage('Image URL must start with http(s)://')
];

// ---------- Dashboard ----------
router.get('/', wrap(async (req, res) => {
  const [[stats]] = await db.query(
    `SELECT (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM products) AS products,
            (SELECT COUNT(*) FROM orders) AS orders,
            (SELECT COALESCE(SUM(total),0) FROM orders WHERE status <> 'cancelled') AS revenue`);
  const [lowStock] = await db.query('SELECT id, name, stock FROM products WHERE stock <= 5 ORDER BY stock LIMIT 8');
  const [flagged] = await db.query(
    `SELECT o.id, o.total, o.fraud_reason, u.name FROM orders o JOIN users u ON u.id = o.user_id
      WHERE o.fraud_flag = 1 ORDER BY o.created_at DESC LIMIT 5`);

  // AI (difficult): predictive stock management = stock / average daily sales over last 30 days
  const [sales] = await db.query(
    `SELECT p.id, p.name, p.stock, s.sold
       FROM products p
       JOIN (SELECT oi.product_id, SUM(oi.quantity) AS sold
               FROM order_items oi JOIN orders o ON o.id = oi.order_id
              WHERE o.created_at >= NOW() - INTERVAL 30 DAY AND o.status <> 'cancelled'
              GROUP BY oi.product_id) s ON s.product_id = p.id`);
  const predictions = sales
    .map((r) => ({ id: r.id, name: r.name, stock: r.stock, daily: Number(r.sold) / 30, daysLeft: Math.floor(r.stock / (Number(r.sold) / 30)) }))
    .sort((a, b) => a.daysLeft - b.daysLeft)
    .slice(0, 5);

  res.render('admin/dashboard', { title: 'Admin Dashboard', stats, lowStock, flagged, predictions });
}));

// ---------- AI (easy): product description generator ----------
router.post('/api/generate-description', wrap(async (req, res) => {
  const name = clean(req.body.name).slice(0, 150);
  const category = clean(req.body.category).slice(0, 60);
  if (name.length < 2) return res.status(400).json({ error: 'Enter the product name first.' });
  if (process.env.OPENAI_API_KEY) {
    try {
      const r = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + process.env.OPENAI_API_KEY },
        body: JSON.stringify({
          model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
          max_tokens: 150,
          messages: [
            { role: 'system', content: 'You write short, factual e-commerce product descriptions (maximum 60 words, no emojis).' },
            { role: 'user', content: `Write a product description for: ${name}. Category: ${category || 'General'}.` }
          ]
        })
      });
      const data = await r.json();
      const text = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
      if (text) return res.json({ description: text.trim(), source: 'openai' });
    } catch (e) {
      console.error('OpenAI error:', e.message);
    }
  }
  // Offline fallback (template based) so the feature always works
  res.json({
    description: `${name} is a quality ${category ? category.toLowerCase() : 'product'} made for everyday use. It combines reliable performance, durable materials and great value, making it a smart choice for customers who want dependable quality at a fair price.`,
    source: 'template'
  });
}));

// ---------- Products CRUD ----------
router.get('/products', wrap(async (req, res) => {
  const [products] = await db.query('SELECT p.*, c.name AS category FROM products p LEFT JOIN categories c ON c.id = p.category_id ORDER BY p.id DESC');
  res.render('admin/products', { title: 'Manage Products', products });
}));

router.get('/products/new', wrap(async (req, res) => {
  res.render('admin/product-form', { title: 'Add Product', product: null, errors: [] });
}));

router.post('/products', handleUpload, productRules, wrap(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(422).render('admin/product-form', { title: 'Add Product', product: req.body, errors: errors.array() });
  }
  const urls = (req.files || []).map((f) => '/uploads/' + f.filename);
  if (!urls.length && req.body.image_url) urls.push(req.body.image_url.trim());
  if (!urls.length) urls.push('/images/placeholder.svg');
  const [r] = await db.query(
    'INSERT INTO products (name, description, price, stock, image, category_id) VALUES (?, ?, ?, ?, ?, ?)',
    [req.body.name, req.body.description, req.body.price, req.body.stock, urls[0], req.body.category_id]
  );
  for (const u of urls.slice(1)) await db.query('INSERT INTO product_images (product_id, image_url) VALUES (?, ?)', [r.insertId, u]);
  req.flash('success', 'Product added.');
  res.redirect('/admin/products');
}));

router.get('/products/:id/edit', wrap(async (req, res, next) => {
  const [[product]] = await db.query('SELECT * FROM products WHERE id = ?', [parseInt(req.params.id, 10) || 0]);
  if (!product) return next();
  res.render('admin/product-form', { title: 'Edit Product', product, errors: [] });
}));

router.post('/products/:id', handleUpload, productRules, wrap(async (req, res, next) => {
  const id = parseInt(req.params.id, 10) || 0;
  const [[existing]] = await db.query('SELECT id FROM products WHERE id = ?', [id]);
  if (!existing) return next();
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(422).render('admin/product-form', { title: 'Edit Product', product: { ...req.body, id }, errors: errors.array() });
  }
  await db.query('UPDATE products SET name = ?, description = ?, price = ?, stock = ?, category_id = ? WHERE id = ?',
    [req.body.name, req.body.description, req.body.price, req.body.stock, req.body.category_id, id]);
  const urls = (req.files || []).map((f) => '/uploads/' + f.filename);
  if (!urls.length && req.body.image_url) urls.push(req.body.image_url.trim());
  if (urls.length) {
    await db.query('UPDATE products SET image = ? WHERE id = ?', [urls[0], id]);
    for (const u of urls.slice(1)) await db.query('INSERT INTO product_images (product_id, image_url) VALUES (?, ?)', [id, u]);
  }
  req.flash('success', 'Product updated.');
  res.redirect('/admin/products');
}));

router.post('/products/:id/delete', wrap(async (req, res) => {
  await db.query('DELETE FROM products WHERE id = ?', [parseInt(req.params.id, 10) || 0]);
  req.flash('success', 'Product deleted.');
  res.redirect('/admin/products');
}));

// ---------- Categories ----------
router.get('/categories', wrap(async (req, res) => {
  const [cats] = await db.query('SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) AS product_count FROM categories c ORDER BY c.name');
  res.render('admin/categories', { title: 'Manage Categories', cats });
}));
router.post('/categories', [body('name').customSanitizer(clean).isLength({ min: 2, max: 60 })], wrap(async (req, res) => {
  if (!validationResult(req).isEmpty()) {
    req.flash('error', 'Category name must be 2-60 characters.');
    return res.redirect('/admin/categories');
  }
  try {
    await db.query('INSERT INTO categories (name) VALUES (?)', [req.body.name]);
    req.flash('success', 'Category added.');
  } catch (e) {
    if (e.code !== 'ER_DUP_ENTRY') throw e;
    req.flash('error', 'That category already exists.');
  }
  res.redirect('/admin/categories');
}));
router.post('/categories/:id/delete', wrap(async (req, res) => {
  await db.query('DELETE FROM categories WHERE id = ?', [parseInt(req.params.id, 10) || 0]);
  req.flash('success', 'Category deleted.');
  res.redirect('/admin/categories');
}));

// ---------- Users ----------
router.get('/users', wrap(async (req, res) => {
  const [users] = await db.query('SELECT id, name, email, phone, role, created_at FROM users ORDER BY id');
  res.render('admin/users', { title: 'Users', users });
}));
router.post('/users/:id/role', wrap(async (req, res) => {
  const id = parseInt(req.params.id, 10) || 0;
  const role = req.body.role === 'admin' ? 'admin' : 'user';
  if (id === req.session.user.id) {
    req.flash('error', 'You cannot change your own role.');
  } else {
    await db.query('UPDATE users SET role = ? WHERE id = ?', [role, id]);
    req.flash('success', 'Role updated.');
  }
  res.redirect('/admin/users');
}));

// ---------- Orders ----------
router.get('/orders', wrap(async (req, res) => {
  const [orders] = await db.query('SELECT o.*, u.name AS user_name, u.email FROM orders o JOIN users u ON u.id = o.user_id ORDER BY o.created_at DESC');
  res.render('admin/orders', { title: 'Manage Orders', orders, statuses: STATUSES });
}));
router.get('/orders/:id', wrap(async (req, res, next) => {
  const id = parseInt(req.params.id, 10) || 0;
  const [[order]] = await db.query('SELECT o.*, u.name AS user_name, u.email FROM orders o JOIN users u ON u.id = o.user_id WHERE o.id = ?', [id]);
  if (!order) return next();
  const [items] = await db.query('SELECT * FROM order_items WHERE order_id = ?', [id]);
  res.render('order-detail', { title: `Order #${id}`, order, items, adminView: true });
}));
router.post('/orders/:id/status', wrap(async (req, res) => {
  const id = parseInt(req.params.id, 10) || 0;
  const status = req.body.status;
  if (!STATUSES.includes(status)) {
    req.flash('error', 'Invalid status.');
    return res.redirect('/admin/orders');
  }
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [[order]] = await conn.query('SELECT status FROM orders WHERE id = ? FOR UPDATE', [id]);
    if (order) {
      // cancelling an order puts its items back into stock
      if (status === 'cancelled' && order.status !== 'cancelled') {
        await conn.query('UPDATE products p JOIN order_items oi ON oi.product_id = p.id SET p.stock = p.stock + oi.quantity WHERE oi.order_id = ?', [id]);
      }
      await conn.query('UPDATE orders SET status = ? WHERE id = ?', [status, id]);
    }
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
  req.flash('success', `Order #${id} marked as ${status}.`);
  res.redirect('/admin/orders');
}));

// ---------- Coupons ----------
router.get('/coupons', wrap(async (req, res) => {
  const [coupons] = await db.query('SELECT * FROM coupons ORDER BY id DESC');
  res.render('admin/coupons', { title: 'Manage Coupons', coupons });
}));
router.post('/coupons', [
  body('code').trim().toUpperCase().matches(/^[A-Z0-9]{3,30}$/).withMessage('Code: 3-30 letters or digits'),
  body('discount_percent').isInt({ min: 1, max: 90 }).withMessage('Discount must be 1-90%'),
  body('expires_at').optional({ checkFalsy: true }).isISO8601().withMessage('Invalid date')
], wrap(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    req.flash('error', errors.array().map((e) => e.msg).join('. '));
    return res.redirect('/admin/coupons');
  }
  try {
    await db.query('INSERT INTO coupons (code, discount_percent, expires_at) VALUES (?, ?, ?)',
      [req.body.code, req.body.discount_percent, req.body.expires_at || null]);
    req.flash('success', 'Coupon created.');
  } catch (e) {
    if (e.code !== 'ER_DUP_ENTRY') throw e;
    req.flash('error', 'That coupon code already exists.');
  }
  res.redirect('/admin/coupons');
}));
router.post('/coupons/:id/toggle', wrap(async (req, res) => {
  await db.query('UPDATE coupons SET active = 1 - active WHERE id = ?', [parseInt(req.params.id, 10) || 0]);
  res.redirect('/admin/coupons');
}));
router.post('/coupons/:id/delete', wrap(async (req, res) => {
  await db.query('DELETE FROM coupons WHERE id = ?', [parseInt(req.params.id, 10) || 0]);
  req.flash('success', 'Coupon deleted.');
  res.redirect('/admin/coupons');
}));

module.exports = router;
