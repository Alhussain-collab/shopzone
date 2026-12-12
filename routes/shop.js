const express = require('express');
const { body, validationResult } = require('express-validator');
const Sentiment = require('sentiment');
const db = require('../config/db');
const wrap = require('../middleware/wrap');
const clean = require('../utils/clean');
const { requireLogin } = require('../middleware/auth');

const router = express.Router();
const sentiment = new Sentiment();

const BASE = 'SELECT p.*, c.name AS category FROM products p LEFT JOIN categories c ON c.id = p.category_id';
const SORTS = { newest: 'p.created_at DESC, p.id DESC', price_asc: 'p.price ASC', price_desc: 'p.price DESC', name: 'p.name ASC' };

async function listProducts({ q, categoryId, sort }) {
  let sql = BASE + ' WHERE 1=1';
  const params = [];
  if (q) {
    sql += ' AND (p.name LIKE ? OR p.description LIKE ?)';
    params.push('%' + q + '%', '%' + q + '%');
  }
  if (categoryId) {
    sql += ' AND p.category_id = ?';
    params.push(categoryId);
  }
  sql += ' ORDER BY ' + (SORTS[sort] || SORTS.newest); // whitelisted, never user text
  const [rows] = await db.query(sql, params);
  return rows;
}

// ---------- Home ----------
router.get('/', wrap(async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 100);
  const categoryId = parseInt(req.query.category, 10) || null;
  const sort = String(req.query.sort || 'newest');
  const products = await listProducts({ q, categoryId, sort });
  res.render('home', {
    title: 'ShopZone - Home', heading: q ? `Results for "${q}"` : 'All products',
    products, q, selectedCategory: categoryId, sort, showHero: !q && !categoryId
  });
}));

// ---------- Search results ----------
router.get('/search', wrap(async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 100);
  const sort = String(req.query.sort || 'newest');
  const products = await listProducts({ q, sort });
  res.render('home', {
    title: 'Search - ShopZone', heading: q ? `Search results for "${q}" (${products.length})` : 'Search products',
    products, q, selectedCategory: null, sort, showHero: false
  });
}));

// ---------- Category listing ----------
router.get('/category/:name', wrap(async (req, res, next) => {
  const [[cat]] = await db.query('SELECT id, name FROM categories WHERE name = ?', [req.params.name]);
  if (!cat) return next();
  const sort = String(req.query.sort || 'newest');
  const products = await listProducts({ categoryId: cat.id, sort });
  res.render('home', {
    title: `${cat.name} - ShopZone`, heading: `Category: ${cat.name}`,
    products, q: '', selectedCategory: cat.id, sort, showHero: false
  });
}));

// ---------- Product details ----------
router.get('/product/:id', wrap(async (req, res, next) => {
  const id = parseInt(req.params.id, 10);
  if (!id) return next();
  const [[product]] = await db.query(BASE + ' WHERE p.id = ?', [id]);
  if (!product) return next();

  const [imgs] = await db.query('SELECT image_url FROM product_images WHERE product_id = ? ORDER BY id', [id]);
  const images = [product.image, ...imgs.map((i) => i.image_url)].filter(Boolean);

  const [reviews] = await db.query(
    'SELECT r.*, u.name AS user_name FROM reviews r JOIN users u ON u.id = r.user_id WHERE r.product_id = ? ORDER BY r.created_at DESC', [id]);
  const avgRating = reviews.length ? reviews.reduce((s, r) => s + r.rating, 0) / reviews.length : 0;
  const myReview = req.session.user ? reviews.find((r) => r.user_id === req.session.user.id) : null;

  // AI (easy): related products = same category
  const [related] = await db.query(BASE + ' WHERE p.category_id = ? AND p.id <> ? ORDER BY RAND() LIMIT 4', [product.category_id, id]);

  // AI (moderate): "customers who bought this also bought" = co-occurrence in orders
  const [alsoBought] = await db.query(
    `SELECT p.id, p.name, p.price, p.image, p.stock, p.description, NULL AS category, COUNT(*) AS freq
       FROM order_items a
       JOIN order_items b ON b.order_id = a.order_id AND b.product_id <> a.product_id
       JOIN products p ON p.id = b.product_id
      WHERE a.product_id = ?
      GROUP BY p.id
      ORDER BY freq DESC LIMIT 4`, [id]);

  res.render('product', {
    title: `${product.name} - ShopZone`, product, images: images.length ? images : ['/images/placeholder.svg'],
    reviews, avgRating, myReview, related, alsoBought
  });
}));

// ---------- Reviews + sentiment analysis ----------
router.post('/product/:id/review', requireLogin, [
  body('rating').isInt({ min: 1, max: 5 }).withMessage('Rating must be between 1 and 5'),
  body('comment').customSanitizer(clean).isLength({ min: 3, max: 1000 }).withMessage('Review must be 3-1000 characters')
], wrap(async (req, res, next) => {
  const id = parseInt(req.params.id, 10);
  const [[product]] = await db.query('SELECT id FROM products WHERE id = ?', [id]);
  if (!product) return next();
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    req.flash('error', errors.array().map((e) => e.msg).join('. '));
    return res.redirect('/product/' + id);
  }
  const result = sentiment.analyze(req.body.comment); // npm "sentiment" library
  const label = result.score > 0 ? 'positive' : result.score < 0 ? 'negative' : 'neutral';
  await db.query(
    `INSERT INTO reviews (product_id, user_id, rating, comment, sentiment, sentiment_score)
     VALUES (?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE rating = VALUES(rating), comment = VALUES(comment),
       sentiment = VALUES(sentiment), sentiment_score = VALUES(sentiment_score), created_at = NOW()`,
    [id, req.session.user.id, req.body.rating, req.body.comment, label, result.score]
  );
  req.flash('success', 'Thanks for your review!');
  res.redirect('/product/' + id);
}));

// ---------- AI (easy): search autocomplete (LIKE + AJAX) ----------
router.get('/api/search', wrap(async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 60);
  if (q.length < 2) return res.json([]);
  const [rows] = await db.query('SELECT id, name, price FROM products WHERE name LIKE ? ORDER BY name LIMIT 6', ['%' + q + '%']);
  res.json(rows);
}));

// ---------- AI (easy): rule-based FAQ chatbot ----------
const RULES = [
  { k: ['hello', 'hi', 'hey', 'salam'], a: 'Hello! I am the ShopZone assistant. Ask me about shipping, payment, returns, coupons or your orders.' },
  { k: ['ship', 'deliver'], a: 'Shipping costs SAR 15 and is free for orders of SAR 300 or more (after discount). Delivery takes 2-5 working days.' },
  { k: ['pay', 'cash', 'cod', 'card'], a: 'We currently support Cash on Delivery: you pay the courier when your order arrives.' },
  { k: ['return', 'refund', 'exchange'], a: 'You can return unused items within 14 days of delivery. Contact us from the Contact page with your order number.' },
  { k: ['coupon', 'discount', 'promo', 'code', 'offer'], a: 'Enter a coupon code on the checkout page. Try WELCOME10 for 10% off your first order.' },
  { k: ['order', 'track', 'status'], a: 'Open "My Orders" from the user menu to see the status of each order (pending, processing, shipped, delivered).' },
  { k: ['password', 'account', 'profile', 'login', 'register'], a: 'You can register from the top menu. After logging in, open "My Account" to edit your profile or change your password.' },
  { k: ['contact', 'support', 'help', 'phone', 'email'], a: 'You can reach us from the Contact page or at support@shopzone.com.' }
];
router.get('/api/chat', wrap(async (req, res) => {
  const msg = String(req.query.msg || '').toLowerCase().trim().slice(0, 200);
  if (!msg) return res.json({ reply: 'Please type a question.' });
  const rule = RULES.find((r) => r.k.some((w) => msg.includes(w)));
  if (rule) return res.json({ reply: rule.a });
  // Fallback: product lookup by keyword
  const words = msg.split(/\s+/).filter((w) => w.length > 2).slice(0, 4);
  for (const w of words) {
    const [rows] = await db.query('SELECT id, name, price FROM products WHERE name LIKE ? LIMIT 3', ['%' + w + '%']);
    if (rows.length) {
      return res.json({ reply: 'I found these products: ' + rows.map((r) => `${r.name} (SAR ${Number(r.price).toFixed(2)})`).join(', ') + '. Use the search bar to open them.' });
    }
  }
  res.json({ reply: 'Sorry, I did not understand. Try asking about shipping, payment, returns, coupons or orders.' });
}));

// ---------- Static pages ----------
router.get('/about', (req, res) => res.render('about', { title: 'About Us' }));
router.get('/faq', (req, res) => res.render('faq', { title: 'FAQ' }));
router.get('/contact', (req, res) => res.render('contact', { title: 'Contact Us', errors: [], old: {} }));
router.post('/contact', [
  body('name').customSanitizer(clean).isLength({ min: 2, max: 100 }).withMessage('Name is required'),
  body('email').trim().isEmail().withMessage('Enter a valid email'),
  body('message').customSanitizer(clean).isLength({ min: 5, max: 1000 }).withMessage('Message must be 5-1000 characters')
], (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(422).render('contact', { title: 'Contact Us', errors: errors.array(), old: req.body });
  req.flash('success', 'Thank you! Your message has been received.');
  res.redirect('/contact');
});

module.exports = router;
