require('dotenv').config();
const mysql = require('mysql2');

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  port: process.env.DB_PORT || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASS || '',
  database: process.env.DB_NAME || 'shopzone',
  allowPublicKeyRetrieval: true,
  waitForConnections: true,
  connectionLimit: 10,
  charset: 'utf8mb4'
});

// Promise API: const [rows] = await db.query('SELECT ... WHERE id = ?', [id]);
module.exports = pool.promise();
