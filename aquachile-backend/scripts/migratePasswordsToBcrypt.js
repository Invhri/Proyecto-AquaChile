require('dotenv').config();
const pool = require('../db');
const { hashPassword, isPasswordHash } = require('../services/passwordService');

async function migratePasswords() {
  const applyChanges = process.argv.includes('--apply');
  let client;
  let transactionOpen = false;

  try {
    client = await pool.connect();
    if (applyChanges) {
      await client.query('BEGIN');
      transactionOpen = true;
    }

    const users = await client.query(
      `SELECT id, password
       FROM Usuario
       ORDER BY id ASC
       ${applyChanges ? 'FOR UPDATE' : ''}`
    );
    const passwordsToMigrate = users.rows.filter((user) => !isPasswordHash(user.password));

    if (!applyChanges) {
      console.log(`Revisión completada: ${passwordsToMigrate.length} contraseña(s) requieren hash.`);
      return;
    }

    for (const user of passwordsToMigrate) {
      const passwordHash = await hashPassword(user.password);
      await client.query(
        'UPDATE Usuario SET password = $1 WHERE id = $2',
        [passwordHash, user.id]
      );
    }

    await client.query('COMMIT');
    transactionOpen = false;
    console.log(`Migración completada: ${passwordsToMigrate.length} contraseña(s) protegidas.`);
  } catch (error) {
    if (transactionOpen) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        console.error('No se pudo revertir la transacción de contraseñas:', rollbackError.message);
      }
    }
    throw error;
  } finally {
    if (client) client.release();
    await pool.end();
  }
}

if (require.main === module) {
  migratePasswords().catch((error) => {
    console.error('No se pudo completar la migración de contraseñas:', error.message);
    process.exitCode = 1;
  });
}

module.exports = migratePasswords;
