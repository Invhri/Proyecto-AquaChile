const assert = require('node:assert/strict');
const { test } = require('node:test');
const { hashPassword, isPasswordHash, verifyPassword } = require('./passwordService');

test('hashPassword crea un hash bcrypt verificable', async () => {
  const passwordHash = await hashPassword('password123');

  assert.equal(isPasswordHash(passwordHash), true);
  assert.equal(await verifyPassword('password123', passwordHash), true);
  assert.equal(await verifyPassword('incorrecta', passwordHash), false);
});

test('verifyPassword permite validar contraseñas planas durante la migración', async () => {
  assert.equal(await verifyPassword('password123', 'password123'), true);
  assert.equal(await verifyPassword('incorrecta', 'password123'), false);
  assert.equal(isPasswordHash('$2b$12$texto-antiguo-no-hasheado'), false);
});
