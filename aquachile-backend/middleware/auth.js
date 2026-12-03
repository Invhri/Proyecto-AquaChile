const jwt = require('jsonwebtoken');

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32) {
    throw new Error('JWT_SECRET no está configurado o tiene menos de 32 bytes.');
  }
  return secret;
}

function createAccessToken(user) {
  return jwt.sign(
    { correo: user.correo, rol: user.rol },
    getJwtSecret(),
    {
      algorithm: 'HS256',
      subject: String(user.id),
      expiresIn: process.env.JWT_EXPIRES_IN || '1h'
    }
  );
}

function authenticateToken(req, res, next) {
  const authorization = req.get('authorization') || '';
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return res.status(401).json({ error: 'Se requiere autenticación.' });
  }

  let secret;
  try {
    secret = getJwtSecret();
  } catch {
    return res.status(500).json({ error: 'La autenticación no está configurada en el servidor.' });
  }

  try {
    const payload = jwt.verify(match[1], secret, { algorithms: ['HS256'] });
    const userId = Number(payload.sub);
    if (!Number.isSafeInteger(userId) || userId < 1 || typeof payload.rol !== 'string') {
      return res.status(401).json({ error: 'Token inválido o expirado.' });
    }
    req.auth = {
      userId,
      correo: payload.correo,
      rol: payload.rol
    };
    return next();
  } catch {
    return res.status(401).json({ error: 'Token inválido o expirado.' });
  }
}

function authorizeRoles(...roles) {
  return (req, res, next) => {
    if (!req.auth || !roles.includes(req.auth.rol)) {
      return res.status(403).json({ error: 'No tienes permisos para acceder a este recurso.' });
    }
    return next();
  };
}

module.exports = { authenticateToken, authorizeRoles, createAccessToken };
