// Switches the 20 sample products to the local images in public/images/products/
// (instead of random picsum.photos pictures). Keeps all your users, orders and other data.
// Run once:  npm run fix-images
require('dotenv').config();
const db = require('./config/db');

(async () => {
  try {
    await db.query("UPDATE products SET image = CONCAT('/images/products/p', id, '-1.jpg') WHERE id BETWEEN 1 AND 20");
    await db.query('DELETE FROM product_images WHERE product_id BETWEEN 1 AND 20');
    await db.query("INSERT INTO product_images (product_id, image_url) SELECT id, CONCAT('/images/products/p', id, '-2.jpg') FROM products WHERE id BETWEEN 1 AND 20");
    await db.query("INSERT INTO product_images (product_id, image_url) SELECT id, CONCAT('/images/products/p', id, '-3.jpg') FROM products WHERE id BETWEEN 1 AND 20");
    console.log('Product images updated. Refresh the site with Ctrl+F5.');
  } catch (e) {
    console.error('Could not update images:', e.message);
    process.exitCode = 1;
  } finally {
    process.exit();
  }
})();
