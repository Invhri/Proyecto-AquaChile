const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');

const bcryptHashPattern = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;
const bcryptRounds = 12;

function isPasswordHash(value) {
  return typeof value === 'string' && bcryptHashPattern.test(value);
}

function safeEqual(first, second) {
  const firstBuffer = Buffer.from(first);
  const secondBuffer = Buffer.from(second);
  return firstBuffer.length === secondBuffer.length
    && crypto.timingSafeEqual(firstBuffer, secondBuffer);
}

async function hashPassword(password) {
  return bcrypt.hash(password, bcryptRounds);
}

async function verifyPassword(password, storedPassword) {
  if (typeof password !== 'string' || typeof storedPassword !== 'string') {
    return false;
  }
  if (isPasswordHash(storedPassword)) {
    return bcrypt.compare(password, storedPassword);
  }
  return safeEqual(password, storedPassword);
}

module.exports = { hashPassword, isPasswordHash, verifyPassword };
