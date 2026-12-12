const express = require('express');
const bcrypt = require('bcryptjs');
const { body, validationResult } = require('express-validator');
const db = require('../config/db');
const wrap = require('../middleware/wrap');
const clean = require('../utils/clean');
const { requireLogin } = require('../middleware/auth');

const router = express.Router();
router.use(requireLogin);

router.get('/', wrap(async (req, res) => {
  const uid = req.session.user.id;
  const [[profile]] = await db.query('SELECT name, email, address, phone, created_at FROM users WHERE id = ?', [uid]);
  const [orders] = await db.query('SELECT id, total, status, created_at FROM orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 5', [uid]);
  res.render('account', { title: 'My Account', profile, orders });
}));

router.post('/profile', [
  body('name').customSanitizer(clean).isLength({ min: 2, max: 100 }).withMessage('Name must be 2-100 characters'),
  body('address').customSanitizer(clean).isLength({ min: 5, max: 255 }).withMessage('Address must be 5-255 characters'),
  body('phone').trim().matches(/^[0-9+\-\s]{7,15}$/).withMessage('Enter a valid phone number')
], wrap(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    req.flash('error', errors.array().map((e) => e.msg).join('. '));
    return res.redirect('/account');
  }
  await db.query('UPDATE users SET name = ?, address = ?, phone = ? WHERE id = ?', [req.body.name, req.body.address, req.body.phone, req.session.user.id]);
  req.session.user.name = req.body.name;
  req.flash('success', 'Profile updated.');
  res.redirect('/account');
}));

router.post('/password', [
  body('current_password').notEmpty().withMessage('Enter your current password'),
  body('new_password').isLength({ min: 8 }).withMessage('New password must be at least 8 characters')
    .matches(/[A-Za-z]/).withMessage('New password must contain a letter')
    .matches(/\d/).withMessage('New password must contain a number'),
  body('confirm_password').custom((v, { req }) => v === req.body.new_password).withMessage('Passwords do not match')
], wrap(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    req.flash('error', errors.array().map((e) => e.msg).join('. '));
    return res.redirect('/account');
  }
  const [[u]] = await db.query('SELECT password FROM users WHERE id = ?', [req.session.user.id]);
  if (!(await bcrypt.compare(req.body.current_password, u.password))) {
    req.flash('error', 'Current password is incorrect.');
    return res.redirect('/account');
  }
  const hash = await bcrypt.hash(req.body.new_password, 10);
  await db.query('UPDATE users SET password = ? WHERE id = ?', [hash, req.session.user.id]);
  req.flash('success', 'Password changed successfully.');
  res.redirect('/account');
}));

module.exports = router;
