# ShopZone - E-Commerce Web Application

Course project for **E-Commerce (ITAP 4371), Fall 2026**.
Stack: **Node.js, Express.js, MySQL, EJS, HTML/CSS/JS (Bootstrap 5)**.

## 1. Requirements
- Node.js 18 or newer
- MySQL 8 (or MariaDB 10.5+)

## 2. How to run
Open a terminal **inside the project folder** (the one that contains `package.json`).
```bash
# 1) install dependencies
npm install

# 2) create the .env file, then open it and set DB_PASS (your MySQL password) and SESSION_SECRET
#    Windows PowerShell / macOS / Linux:  cp .env.example .env
#    Windows cmd:                         copy .env.example .env

# 3) create the database, tables and sample data (20 products, 5 categories, 3 coupons)
npm run setup-db            # works on every OS, no mysql command needed
#    (alternative on macOS/Linux/cmd: mysql -u root -p < schema.sql
#     NOTE: "<" does not work in PowerShell)

# 4) create the admin + demo user and demo orders
npm run seed                # steps 3 + 4 together: npm run setup

# 5) start the server
npm start                   # open http://localhost:3000
```

### Demo accounts (created by `npm run seed`)
| Role  | Email               | Password  |
|-------|---------------------|-----------|
| Admin | admin@shopzone.com  | Admin@123 |
| User  | user@shopzone.com   | User@1234 |

Coupon codes: `WELCOME10` (10%), `SAVE20` (20%), `LOYAL5` (5%).

## 3. Features

**Mandatory pages:** Home `/`, Product details `/product/:id`, Checkout `/checkout`, Register `/register`, Login `/login`.

**Extra pages (more than the required 5):** Cart `/cart`, My Account `/account`, Orders `/orders` and `/orders/:id`, Order success `/order-success`, Category `/category/:name`, Search `/search?q=`, Product reviews & ratings, About / Contact / FAQ, Admin panel `/admin` (dashboard, products CRUD with image upload, categories, orders, users, coupons).

**Security (8 of 8):**
1. Password hashing with `bcryptjs` (10 salt rounds)
2. SQL injection prevention: prepared statements (`?` placeholders) everywhere
3. XSS prevention: EJS escaping (`<%= %>`), input sanitising, `textContent` in client JS
4. Authentication & authorisation: sessions + `requireLogin` / `requireAdmin` middleware (user vs admin)
5. CSRF protection on all POST forms (`csrf-sync`; `csurf` is deprecated)
6. Input validation, client side (HTML5 + JS) and server side (`express-validator`)
7. Secure sessions: HttpOnly cookie, SameSite, 2h expiry, session id regenerated on login, secrets in `.env`
8. Rate limiting on login (`express-rate-limit`, 5 failed attempts / 15 min)

**AI features:**
- Search autocomplete (LIKE query + AJAX)
- Related products (same category)
- Rule-based FAQ chatbot (with product lookup fallback)
- Product description auto-generation (OpenAI API if `OPENAI_API_KEY` is set, template fallback otherwise)
- "Customers who bought this also bought" (MySQL co-occurrence query)
- Sentiment analysis of reviews (`sentiment` npm package)
- Dynamic discount suggestion at checkout (cart value + purchase history)
- Rule-based fraud detection on orders (flagged in admin)
- Predictive stock management (days until stock-out from last 30 days of sales)

## 4. Project structure
```
server.js            app setup: sessions, CSRF, flash, routes, error handling
config/db.js         MySQL connection pool (mysql2)
middleware/          auth.js (requireLogin, requireAdmin), wrap.js
routes/              auth, shop, cart, checkout, account, admin
utils/               pricing.js (totals, shipping), clean.js (sanitiser)
views/               EJS templates (+ partials, admin/)
public/              css, js, images, uploads/
schema.sql           database schema + sample data
seed.js              admin/demo users + demo orders
docs/                ER diagram, architecture diagram, demo script, viva notes
```

## 5. Troubleshooting
- `Access denied for user` -> check `DB_USER` / `DB_PASS` in `.env`.
- `Unknown database 'shopzone'` -> run step 2 (`schema.sql`).
- `Missing SESSION_SECRET` -> create `.env` from `.env.example`.
- Sample product images are local files in `public/images/products/`. Already created the database before this change? Run `npm run fix-images` once. To use real photos, edit a product in the admin panel and upload or paste an image.
- Login locked after 5 wrong attempts -> wait 15 minutes or restart the server.
