require('dotenv').config();
const path = require('path');
const express = require('express');
const session = require('express-session');
const flash = require('connect-flash');
const { csrfSync } = require('csrf-sync');
const db = require('./config/db');

if (!process.env.SESSION_SECRET) {
  console.error('Missing SESSION_SECRET in .env - copy .env.example to .env first.');
  process.exit(1);
}

const app = express();
const isProd = process.env.NODE_ENV === 'production';

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.disable('x-powered-by');

// Basic security headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.use(express.static(path.join(__dirname, 'public')));
app.use(express.urlencoded({ extended: false }));
app.use(express.json());

// Secure session: HttpOnly cookie, expiry, secret from .env
app.use(session({
  name: 'shopzone.sid',
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: isProd, maxAge: 1000 * 60 * 60 * 2 } // 2 hours
}));
app.use(flash());

// CSRF protection for every POST (token in hidden field "_csrf", ?_csrf= or x-csrf-token header)
const { csrfSynchronisedProtection, generateToken } = csrfSync({
  getTokenFromRequest: (req) => (req.body && req.body._csrf) || req.query._csrf || req.headers['x-csrf-token']
});
app.use(csrfSynchronisedProtection);

// Data available in every view
app.use(async (req, res, next) => {
  try {
    res.locals.csrfToken = generateToken(req);
    res.locals.user = req.session.user || null;
    res.locals.success = req.flash('success');
    res.locals.error = req.flash('error');
    res.locals.q = '';
    res.locals.cartCount = 0;
    const [cats] = await db.query('SELECT id, name FROM categories ORDER BY name');
    res.locals.categories = cats;
    if (req.session.user) {
      const [[row]] = await db.query('SELECT COALESCE(SUM(quantity), 0) AS c FROM cart_items WHERE user_id = ?', [req.session.user.id]);
      res.locals.cartCount = row.c;
    }
    next();
  } catch (err) {
    next(err);
  }
});

app.use('/', require('./routes/auth'));
app.use('/', require('./routes/shop'));
app.use('/cart', require('./routes/cart'));
app.use('/', require('./routes/checkout'));
app.use('/account', require('./routes/account'));
app.use('/admin', require('./routes/admin'));

// 404
app.use((req, res) => {
  res.status(404).render('error', { title: 'Not found', code: 404, message: 'The page you are looking for does not exist.' });
});

// Error handler
app.use((err, req, res, next) => {
  if (err.code === 'EBADCSRFTOKEN' || err.statusCode === 403) {
    return res.status(403).render('error', { title: 'Forbidden', code: 403, message: 'Invalid or missing security token. Please go back, refresh the page and try again.' });
  }
  console.error(err);
  res.status(500).render('error', { title: 'Server error', code: 500, message: 'Something went wrong on our side. Please try again.' });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`ShopZone running on http://localhost:${PORT}`));
