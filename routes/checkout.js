const express = require('express');
const { body, validationResult } = require('express-validator');
const db = require('../config/db');
const wrap = require('../middleware/wrap');
const clean = require('../utils/clean');
const { requireLogin } = require('../middleware/auth');
const { calcTotals } = require('../utils/pricing');

const router = express.Router();

async function findCoupon(conn, code) {
  const [[c]] = await conn.query(
    'SELECT code, discount_percent FROM coupons WHERE code = ? AND active = 1 AND (expires_at IS NULL OR expires_at >= CURDATE())',
    [String(code || '').trim().toUpperCase()]
  );
  return c ? { code: c.code, percent: c.discount_percent } : null;
}

// AI (moderate): simple dynamic discount suggestion from cart value + purchase history
function suggestCoupon(subtotal, orderCount) {
  if (orderCount === 0) return { code: 'WELCOME10', text: 'First order? Use WELCOME10 for 10% off.' };
  if (subtotal >= 1000) return { code: 'SAVE20', text: 'Big basket! Use SAVE20 for 20% off.' };
  if (orderCount >= 2) return { code: 'LOYAL5', text: 'Thanks for shopping with us again. Use LOYAL5 for 5% off.' };
  return null;
}

// ---------- Checkout page ----------
router.get('/checkout', requireLogin, wrap(async (req, res) => {
  const uid = req.session.user.id;
  const [items] = await db.query(
    `SELECT ci.id, ci.quantity, p.id AS product_id, p.name, p.price, p.stock, p.image
       FROM cart_items ci JOIN products p ON p.id = ci.product_id WHERE ci.user_id = ? ORDER BY ci.id`, [uid]);
  if (!items.length) {
    req.flash('error', 'Your cart is empty.');
    return res.redirect('/cart');
  }
  const coupon = req.session.coupon || null;
  const totals = calcTotals(items, coupon);
  const [[profile]] = await db.query('SELECT address, phone FROM users WHERE id = ?', [uid]);
  const [[{ c: orderCount }]] = await db.query('SELECT COUNT(*) AS c FROM orders WHERE user_id = ?', [uid]);
  const suggestion = coupon ? null : suggestCoupon(totals.subtotal, orderCount);
  res.render('checkout', { title: 'Checkout', items, totals, coupon, profile, suggestion, errors: [] });
}));

router.post('/checkout/coupon', requireLogin, wrap(async (req, res) => {
  const coupon = await findCoupon(db, req.body.code);
  if (!coupon) {
    req.flash('error', 'Invalid or expired coupon code.');
  } else {
    req.session.coupon = coupon;
    req.flash('success', `Coupon ${coupon.code} applied: ${coupon.percent}% off.`);
  }
  res.redirect('/checkout');
}));

router.post('/checkout/coupon/remove', requireLogin, (req, res) => {
  delete req.session.coupon;
  res.redirect('/checkout');
});

// ---------- Place order (transaction) ----------
router.post('/checkout/place', requireLogin, [
  body('address').customSanitizer(clean).isLength({ min: 5, max: 255 }).withMessage('Shipping address must be 5-255 characters'),
  body('phone').trim().matches(/^[0-9+\-\s]{7,15}$/).withMessage('Enter a valid phone number'),
  body('payment_method').equals('cod').withMessage('Please select a payment method')
], wrap(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    req.flash('error', errors.array().map((e) => e.msg).join('. '));
    return res.redirect('/checkout');
  }
  const uid = req.session.user.id;
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [items] = await conn.query(
      `SELECT ci.product_id, ci.quantity, p.name, p.price, p.stock
         FROM cart_items ci JOIN products p ON p.id = ci.product_id
        WHERE ci.user_id = ? FOR UPDATE`, [uid]);
    if (!items.length) {
      await conn.rollback();
      req.flash('error', 'Your cart is empty.');
      return res.redirect('/cart');
    }
    for (const it of items) {
      if (it.quantity > it.stock) {
        await conn.rollback();
        req.flash('error', `Not enough stock for "${it.name}" (only ${it.stock} left). Please update your cart.`);
        return res.redirect('/cart');
      }
    }
    const coupon = req.session.coupon ? await findCoupon(conn, req.session.coupon.code) : null;
    const totals = calcTotals(items, coupon);

    // AI (difficult): rule-based fraud detection
    const [[{ c: recent }]] = await conn.query(
      'SELECT COUNT(*) AS c FROM orders WHERE user_id = ? AND created_at >= NOW() - INTERVAL 1 HOUR', [uid]);
    const reasons = [];
    if (totals.total > 5000) reasons.push('High order value');
    if (items.some((i) => i.quantity >= 10)) reasons.push('Bulk quantity of one item');
    if (recent >= 3) reasons.push('Several orders within one hour');

    const [order] = await conn.query(
      `INSERT INTO orders (user_id, subtotal, discount, shipping, total, coupon_code, shipping_address, phone,
                           payment_method, status, fraud_flag, fraud_reason)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'cod', 'pending', ?, ?)`,
      [uid, totals.subtotal, totals.discount, totals.shipping, totals.total, coupon ? coupon.code : null,
        req.body.address, req.body.phone, reasons.length ? 1 : 0, reasons.length ? reasons.join('; ') : null]
    );
    for (const it of items) {
      await conn.query('INSERT INTO order_items (order_id, product_id, product_name, price, quantity) VALUES (?, ?, ?, ?, ?)',
        [order.insertId, it.product_id, it.name, it.price, it.quantity]);
      await conn.query('UPDATE products SET stock = stock - ? WHERE id = ?', [it.quantity, it.product_id]);
    }
    await conn.query('DELETE FROM cart_items WHERE user_id = ?', [uid]);
    await conn.commit();
    delete req.session.coupon;
    res.redirect('/order-success?id=' + order.insertId);
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}));

// ---------- Order success ----------
router.get('/order-success', requireLogin, wrap(async (req, res) => {
  const id = parseInt(req.query.id, 10);
  const [[order]] = await db.query('SELECT * FROM orders WHERE id = ? AND user_id = ?', [id || 0, req.session.user.id]);
  if (!order) return res.redirect('/orders');
  res.render('order-success', { title: 'Order placed', order });
}));

// ---------- Order history + details ----------
router.get('/orders', requireLogin, wrap(async (req, res) => {
  const [orders] = await db.query('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC', [req.session.user.id]);
  res.render('orders', { title: 'My Orders', orders });
}));

router.get('/orders/:id', requireLogin, wrap(async (req, res, next) => {
  const id = parseInt(req.params.id, 10);
  const [[order]] = await db.query('SELECT * FROM orders WHERE id = ? AND user_id = ?', [id || 0, req.session.user.id]);
  if (!order) return next();
  const [items] = await db.query('SELECT * FROM order_items WHERE order_id = ?', [id]);
  res.render('order-detail', { title: `Order #${id}`, order, items, adminView: false });
}));

module.exports = router;
