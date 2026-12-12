// Basic input sanitizer: removes angle brackets and trims (output is also escaped by EJS <%= %>)
module.exports = (v) => String(v == null ? '' : v).replace(/[<>]/g, '').trim();
