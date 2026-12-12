const express = require('express');
const db = require('../config/db');
const wrap = require('../middleware/wrap');
const { requireLogin } = require('../middleware/auth');
const { calcTotals } = require('../utils/pricing');

const router = express.Router();
router.use(requireLogin); // cart is for logged-in users only

async function getCart(userId) {
  const [items] = await db.query(
    `SELECT ci.id, ci.quantity, p.id AS product_id, p.name, p.price, p.stock, p.image
       FROM cart_items ci JOIN products p ON p.id = ci.product_id
      WHERE ci.user_id = ? ORDER BY ci.id`, [userId]);
  return items;
}

router.get('/', wrap(async (req, res) => {
  const items = await getCart(req.session.user.id);
  const totals = calcTotals(items, null);
  res.render('cart', { title: 'Your Cart', items, totals });
}));

router.post('/add', wrap(async (req, res) => {
  const productId = parseInt(req.body.product_id, 10);
  const qty = Math.max(1, Math.min(parseInt(req.body.quantity, 10) || 1, 99));
  const [[product]] = await db.query('SELECT id, name, stock FROM products WHERE id = ?', [productId]);
  if (!product) {
    req.flash('error', 'Product not found.');
    return res.redirect('/');
  }
  if (product.stock < 1) {
    req.flash('error', 'Sorry, this product is out of stock.');
    return res.redirect('/product/' + productId);
  }
  await db.query(
    `INSERT INTO cart_items (user_id, product_id, quantity) VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE quantity = LEAST(quantity + VALUES(quantity), ?)`,
    [req.session.user.id, productId, Math.min(qty, product.stock), product.stock]
  );
  req.flash('success', `${product.name} added to your cart.`);
  res.redirect('/cart');
}));

router.post('/update', wrap(async (req, res) => {
  const itemId = parseInt(req.body.item_id, 10);
  const qty = Math.max(1, Math.min(parseInt(req.body.quantity, 10) || 1, 99));
  await db.query(
    `UPDATE cart_items ci JOIN products p ON p.id = ci.product_id
        SET ci.quantity = LEAST(?, p.stock)
      WHERE ci.id = ? AND ci.user_id = ?`,
    [qty, itemId, req.session.user.id]
  );
  res.redirect(req.body.back === 'checkout' ? '/checkout' : '/cart');
}));

router.post('/remove', wrap(async (req, res) => {
  await db.query('DELETE FROM cart_items WHERE id = ? AND user_id = ?', [parseInt(req.body.item_id, 10), req.session.user.id]);
  req.flash('success', 'Item removed.');
  res.redirect(req.body.back === 'checkout' ? '/checkout' : '/cart');
}));

module.exports = router;
