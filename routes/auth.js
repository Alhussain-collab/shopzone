const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const { body, validationResult } = require('express-validator');
const db = require('../config/db');
const wrap = require('../middleware/wrap');
const clean = require('../utils/clean');
const { redirectIfLoggedIn } = require('../middleware/auth');

const router = express.Router();

// Brute-force protection: max 5 failed logins per 15 minutes per IP
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  skipSuccessfulRequests: true,
  // a login only counts as successful when we say so (failed logins also end in a redirect)
  requestWasSuccessful: (req, res) => res.locals.loginOk === true,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    req.flash('error', 'Too many failed login attempts. Please try again in 15 minutes.');
    res.redirect('/login');
  }
});

const registerRules = [
  body('name').customSanitizer(clean).isLength({ min: 2, max: 100 }).withMessage('Name must be 2-100 characters'),
  body('email').trim().isEmail().withMessage('Enter a valid email address').bail()
    .customSanitizer((v) => v.toLowerCase())
    .custom(async (email) => {
      const [rows] = await db.query('SELECT id FROM users WHERE email = ?', [email]); // uniqueness check
      if (rows.length) throw new Error('This email is already registered');
    }),
  body('password').isLength({ min: 8 }).withMessage('Password must be at least 8 characters')
    .matches(/[A-Za-z]/).withMessage('Password must contain a letter')
    .matches(/\d/).withMessage('Password must contain a number'),
  body('confirm_password').custom((v, { req }) => v === req.body.password).withMessage('Passwords do not match'),
  body('address').customSanitizer(clean).isLength({ min: 5, max: 255 }).withMessage('Address must be 5-255 characters'),
  body('phone').trim().matches(/^[0-9+\-\s]{7,15}$/).withMessage('Enter a valid phone number (7-15 digits)')
];

router.get('/register', redirectIfLoggedIn, (req, res) => {
  res.render('register', { title: 'Register', errors: [], old: {} });
});

router.post('/register', redirectIfLoggedIn, registerRules, wrap(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(422).render('register', { title: 'Register', errors: errors.array(), old: req.body });
  }
  const { name, email, password, address, phone } = req.body;
  const hash = await bcrypt.hash(password, 10); // 10 salt rounds
  try {
    await db.query('INSERT INTO users (name, email, password, address, phone) VALUES (?, ?, ?, ?, ?)', [name, email, hash, address, phone]);
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') {
      return res.status(422).render('register', { title: 'Register', errors: [{ msg: 'This email is already registered' }], old: req.body });
    }
    throw e;
  }
  req.flash('success', 'Account created successfully. Please log in.');
  res.redirect('/login');
}));

router.get('/login', redirectIfLoggedIn, (req, res) => {
  res.render('login', { title: 'Login' });
});

router.post('/login', redirectIfLoggedIn, loginLimiter,
  [body('email').trim().isEmail(), body('password').notEmpty()],
  wrap(async (req, res, next) => {
    if (!validationResult(req).isEmpty()) {
      req.flash('error', 'Enter a valid email and password.');
      return res.redirect('/login');
    }
    const email = req.body.email.toLowerCase();
    const [rows] = await db.query('SELECT id, name, email, password, role FROM users WHERE email = ?', [email]);
    const user = rows[0];
    const ok = user && (await bcrypt.compare(req.body.password, user.password));
    if (!ok) {
      req.flash('error', 'Invalid email or password.'); // same message for both cases
      return res.redirect('/login');
    }
    let returnTo = req.session.returnTo || '/';
    if (!returnTo.startsWith('/') || returnTo.startsWith('//')) returnTo = '/';
    // New session id after login (prevents session fixation)
    req.session.regenerate((err) => {
      if (err) return next(err);
      res.locals.loginOk = true;
      req.session.user = { id: user.id, name: user.name, role: user.role };
      req.flash('success', `Welcome back, ${user.name}!`);
      res.redirect(user.role === 'admin' && returnTo === '/' ? '/admin' : returnTo);
    });
  })
);

router.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('shopzone.sid');
    res.redirect('/');
  });
});

module.exports = router;
