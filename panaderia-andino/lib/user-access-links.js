'use strict';
const crypto = require('node:crypto');
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
function createToken() { return crypto.randomBytes(32).toString('base64url'); }
function hashToken(token) {
  return typeof token === 'string' && TOKEN_PATTERN.test(token)
    ? crypto.createHash('sha256').update(token).digest('hex') : null;
}
function publicLink(token, row) {
  if (!hashToken(token) || !row?.expires_at) return null;
  // The fragment never reaches HTTP access logs or the Referer header.
  return { path: '/app.bundle.html#acceso=' + token, kind: row.kind, expiresAt: row.expires_at, delivery: 'manual' };
}
module.exports = { createToken, hashToken, publicLink };
