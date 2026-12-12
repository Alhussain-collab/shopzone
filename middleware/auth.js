// Authentication & authorization middleware (session based, role based)
function requireLogin(req, res, next) {
  if (req.session.user) return next();
  if (req.method === 'GET') {
    req.session.returnTo = req.originalUrl;
  } else if (req.body && /^\d+$/.test(String(req.body.product_id || ''))) {
    req.session.returnTo = '/product/' + req.body.product_id;
  }
  req.flash('error', 'Please log in first to continue.');
  res.redirect('/login');
}

function requireAdmin(req, res, next) {
  if (!req.session.user) {
    if (req.method === 'GET') req.session.returnTo = req.originalUrl;
    req.flash('error', 'Please log in first.');
    return res.redirect('/login');
  }
  if (req.session.user.role !== 'admin') {
    return res.status(403).render('error', { title: 'Forbidden', code: 403, message: 'This area is for administrators only.' });
  }
  next();
}

function redirectIfLoggedIn(req, res, next) {
  if (req.session.user) return res.redirect('/');
  next();
}

module.exports = { requireLogin, requireAdmin, redirectIfLoggedIn };
