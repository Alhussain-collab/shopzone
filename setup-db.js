// Creates the database, tables and sample data from schema.sql.
// Works on Windows/macOS/Linux and does NOT need the "mysql" command-line client.
// Run:  npm run setup-db
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');

(async () => {
  let conn;
  try {
    conn = await mysql.createConnection({
      host: process.env.DB_HOST || 'localhost',
      port: Number(process.env.DB_PORT) || 3306,
      user: process.env.DB_USER || 'root',
      password: process.env.DB_PASS || '',
      allowPublicKeyRetrieval: true,
      multipleStatements: true // schema.sql contains many statements
    });
    const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
    await conn.query(sql);
    console.log('Database "shopzone" is ready (9 tables, 20 products, 5 categories, 3 coupons).');
    console.log('Next step: npm run seed');
  } catch (e) {
    console.error('Database setup failed: ' + (e.message || e.code));
    if (e.code === 'ER_ACCESS_DENIED_ERROR') console.error('-> Wrong DB_USER / DB_PASS in your .env file (is .env created from .env.example?).');
    else if (e.code === 'ECONNREFUSED') console.error('-> MySQL is not running (start the MySQL service) or DB_HOST / DB_PORT in .env are wrong.');
    else if (e.code === 'ENOENT') console.error('-> schema.sql was not found. Run this command from the project folder.');
    process.exitCode = 1;
  } finally {
    if (conn) await conn.end();
  }
})();
