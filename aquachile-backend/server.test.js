const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const { once } = require('node:events');
const { after, before, beforeEach, test } = require('node:test');
const jwt = require('jsonwebtoken');
const { hashPassword, isPasswordHash, verifyPassword } = require('./services/passwordService');
const { createAccessToken } = require('./middleware/auth');

process.env.JWT_SECRET = 'test-secret-that-is-long-enough-for-authentication';

let queryHandler = async () => ({ rows: [], rowCount: 0 });
let clientQueryHandler = async () => ({ rows: [], rowCount: 1 });
const queryCalls = [];
const clientQueryCalls = [];
const poolMock = {
  query: (...args) => {
    queryCalls.push({ sql: args[0], params: args[1] });
    return queryHandler(...args);
  },
  connect: async () => ({
    query: (...args) => {
      clientQueryCalls.push({ sql: args[0], params: args[1] });
      return clientQueryHandler(...args);
    },
    release: () => {}
  })
};
const serviceMocks = {
  resendService: {
    sendEmail: async () => {},
    sendNonSelectionEmail: async () => true,
    sendSelectionEmail: async () => true
  },
  aiService: {
    analyzeCandidate: async () => null
  },
  driveService: {
    saveCvToDrive: async () => {}
  },
  calendarService: {
    listarEventos: async () => []
  }
};

const originalLoad = Module._load;
const serverPath = path.resolve(__dirname, 'server.js');
Module._load = function (request, parent, isMain) {
  if (parent && path.resolve(parent.filename) === serverPath) {
    if (request === 'dotenv') return { config: () => ({}) };
    if (request === './db') return poolMock;
    if (request === './services/resendService') return serviceMocks.resendService;
    if (request === './services/aiService') return serviceMocks.aiService;
    if (request === './services/driveService') return serviceMocks.driveService;
    if (request === './services/calendarService') return serviceMocks.calendarService;
  }
  return originalLoad.call(this, request, parent, isMain);
};
const app = require('./server');
Module._load = originalLoad;

let server;
let uploadedFilePath;
let baseUrl;

before(async () => {
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(() => {
  queryCalls.length = 0;
  clientQueryCalls.length = 0;
  queryHandler = async () => ({ rows: [], rowCount: 0 });
  clientQueryHandler = async () => ({ rows: [], rowCount: 1 });
  uploadedFilePath = undefined;
  serviceMocks.aiService.analyzeCandidate = async () => null;
  serviceMocks.driveService.saveCvToDrive = async () => {};
  serviceMocks.resendService.sendEmail = async () => {};
  serviceMocks.resendService.sendNonSelectionEmail = async () => true;
  serviceMocks.resendService.sendSelectionEmail = async () => true;
});

after(async () => {
  if (uploadedFilePath && fs.existsSync(uploadedFilePath)) {
    await fs.promises.unlink(uploadedFilePath);
  }
  if (server) {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
});

async function request(route, { method = 'GET', json, body, token } = {}) {
  const headers = {};
  let requestBody = body;
  if (token) headers.Authorization = `Bearer ${token}`;
  if (json !== undefined) {
    headers['Content-Type'] = 'application/json';
    requestBody = JSON.stringify(json);
  }

  const response = await fetch(`${baseUrl}${route}`, { method, headers, body: requestBody });
  return { status: response.status, body: await response.json() };
}

function createToken(id, rol) {
  return createAccessToken({
    id,
    correo: `user${id}@example.test`,
    rol
  });
}

test('devuelve las evaluaciones en proceso al administrador', async () => {
  const evaluations = [{
    id: 12,
    candidato_nombre: 'Candidato de prueba',
    cargo: 'Analista',
    fecha_asignacion: '03-12-2026'
  }];
  queryHandler = async () => ({ rows: evaluations, rowCount: evaluations.length });

  const response = await request('/api/evaluaciones/asignadas', {
    token: createToken(4, 'Administrador académico')
  });

  assert.equal(response.status, 200);
  assert.deepEqual(response.body, evaluations);
  assert.match(queryCalls[0].sql, /s\.estado = 'En proceso'/);
  assert.match(queryCalls[0].sql, /\$1::boolean OR u\.id = \$2/);
  assert.deepEqual(queryCalls[0].params, [true, 4]);
});

test('limita las evaluaciones del profesional a su propio usuario autenticado', async () => {
  queryHandler = async () => ({ rows: [], rowCount: 0 });

  const response = await request('/api/evaluaciones/asignadas?correo=admin%40example.test', {
    token: createToken(3, 'Profesional Evaluador')
  });

  assert.equal(response.status, 200);
  assert.deepEqual(queryCalls[0].params, [false, 3]);
});

test('finaliza la evaluación aprobada aunque falle el correo de selección', async () => {
  const lifecycle = [];
  let selectionEmail;
  clientQueryHandler = async (sql) => {
    lifecycle.push(sql.trim().toUpperCase());
    if (sql.includes('SELECT s.id, s.Candidato_id')) {
      return {
        rows: [{
          id: 12,
          candidato_id: 8,
          nombre_completo: 'Ana Pérez',
          correo: 'ana@example.test',
          cargo: 'Analista'
        }],
        rowCount: 1
      };
    }
    return { rows: [], rowCount: 1 };
  };
  serviceMocks.resendService.sendSelectionEmail = async (email) => {
    lifecycle.push('SEND SELECTION EMAIL');
    selectionEmail = email;
    return false;
  };

  const response = await request('/api/evaluaciones', {
    method: 'POST',
    json: { solicitud_id: 12, resultado: 'Aprobado', observaciones: 'Evaluación satisfactoria.' },
    token: createToken(3, 'Profesional Evaluador')
  });

  assert.equal(response.status, 200);
  assert.deepEqual(response.body, {
    mensaje: 'Evaluación registrada con éxito',
    emailSent: false
  });
  assert.deepEqual(selectionEmail, {
    to: 'ana@example.test',
    candidateName: 'Ana Pérez',
    cargo: 'Analista'
  });
  assert.ok(lifecycle.indexOf('COMMIT') > -1);
  assert.ok(lifecycle.indexOf('SEND SELECTION EMAIL') > lifecycle.indexOf('COMMIT'));
  assert.ok(clientQueryCalls.some(({ sql }) => sql.includes("SET estado = 'Finalizada'")));
});

test('devuelve candidatos activos junto con el indicador de solicitud', async () => {
  const candidates = [{
    id: 8,
    nombre_completo: 'Candidato de prueba',
    tiene_solicitud: true
  }];
  queryHandler = async () => ({ rows: candidates, rowCount: candidates.length });

  const response = await request('/api/candidatos', {
    token: createToken(1, 'Analista de Reclutamiento')
  });

  assert.equal(response.status, 200);
  assert.deepEqual(response.body, candidates);
  assert.match(queryCalls[0].sql, /EXISTS\(SELECT 1 FROM Solicitud/);
  assert.match(queryCalls[0].sql, /as tiene_solicitud/i);
});

test('rechaza solicitudes privadas sin JWT antes de consultar la base de datos', async () => {
  const response = await request('/api/candidatos');

  assert.equal(response.status, 401);
  assert.deepEqual(response.body, { error: 'Se requiere autenticación.' });
  assert.equal(queryCalls.length, 0);
});

test('requiere JWT para descargar un CV desde uploads', async () => {
  const response = await request('/uploads/cvs/archivo-inexistente.pdf');

  assert.equal(response.status, 401);
  assert.deepEqual(response.body, { error: 'Se requiere autenticación.' });
});

test('rechaza a un rol sin permisos para administrar usuarios', async () => {
  const response = await request('/api/usuarios', {
    token: createToken(3, 'Profesional Evaluador')
  });

  assert.equal(response.status, 403);
  assert.deepEqual(response.body, {
    error: 'No tienes permisos para acceder a este recurso.'
  });
  assert.equal(queryCalls.length, 0);
});

test('rechaza tokens expirados', async () => {
  const token = jwt.sign(
    { rol: 'Analista de Reclutamiento' },
    process.env.JWT_SECRET,
    { subject: '1', expiresIn: -1 }
  );
  const response = await request('/api/candidatos', { token });

  assert.equal(response.status, 401);
  assert.deepEqual(response.body, { error: 'Token inválido o expirado.' });
});

test('rechaza crear una solicitud si el candidato ya tiene una solicitud', async () => {
  const response = await request('/api/solicitudes', {
    method: 'POST',
    json: { candidato_id: 8 },
    token: createToken(1, 'Analista de Reclutamiento')
  });

  assert.equal(response.status, 409);
  assert.match(response.body.error, /ya tiene una solicitud/);
  assert.deepEqual(queryCalls[0].params, [8]);
});

test('guarda la postulación aunque falle el análisis de IA', async () => {
  let candidateSaved = false;
  queryHandler = async (sql) => {
    if (sql.includes('SELECT id FROM Cargo')) {
      return { rows: [{ id: 5 }], rowCount: 1 };
    }
    if (sql.includes('INSERT INTO Candidato')) {
      candidateSaved = true;
      return { rows: [{ id: 21 }], rowCount: 1 };
    }
    throw new Error('Consulta inesperada durante la prueba.');
  };
  serviceMocks.driveService.saveCvToDrive = async (file) => {
    uploadedFilePath = file.path;
  };
  serviceMocks.aiService.analyzeCandidate = async () => {
    throw new Error('Fallo simulado de Gemini.');
  };

  const form = new FormData();
  form.set('nombreCandidato', 'Postulante de prueba');
  form.set('correoCandidato', 'postulante@example.test');
  form.set('telefonoCandidato', '+56900000000');
  form.set('nombreCargo', 'Analista');
  form.set('origen', 'Externo');
  form.set(
    'cv',
    new Blob(['%PDF-1.7\ncontenido de prueba'], { type: 'application/pdf' }),
    'cv-test.pdf'
  );

  const originalConsoleError = console.error;
  console.error = () => {};
  try {
    const response = await request('/api/postulaciones', { method: 'POST', body: form });

    assert.equal(response.status, 201);
    assert.equal(candidateSaved, true);
    assert.equal(response.body.aiAnalysisComplete, false);
    assert.equal(response.body.emailSent, true);
  } finally {
    console.error = originalConsoleError;
    if (uploadedFilePath && fs.existsSync(uploadedFilePath)) {
      await fs.promises.unlink(uploadedFilePath);
      uploadedFilePath = undefined;
    }
  }
});

test('rechaza el inicio de sesión con credenciales inválidas', async () => {
  const response = await request('/api/login', {
    method: 'POST',
    json: { correo: 'no-existe@example.test', password: 'incorrecta' }
  });

  assert.equal(response.status, 401);
  assert.deepEqual(response.body, { error: 'Correo o contraseña incorrectos' });
});

test('inicia sesión con bcrypt y devuelve un JWT sin exponer el hash', async () => {
  const passwordHash = await hashPassword('password123');
  queryHandler = async () => ({
    rows: [{
      id: 9,
      nombre_completo: 'Usuario de prueba',
      correo: 'usuario@example.test',
      password: passwordHash,
      rol: 'Administrador académico'
    }],
    rowCount: 1
  });

  const response = await request('/api/login', {
    method: 'POST',
    json: { correo: 'usuario@example.test', password: 'password123' }
  });

  assert.equal(response.status, 200);
  assert.equal(typeof response.body.token, 'string');
  assert.deepEqual(response.body.usuario, {
    id: 9,
    nombre_completo: 'Usuario de prueba',
    correo: 'usuario@example.test',
    rol: 'Administrador académico'
  });
  assert.equal(Object.hasOwn(response.body, 'password'), false);
  assert.match(queryCalls[0].sql, /WHERE u\.correo = \$1/);
});

test('convierte a bcrypt una contraseña antigua al iniciar sesión correctamente', async () => {
  let upgradedPassword;
  queryHandler = async (sql, params) => {
    if (sql.includes('FROM Usuario u')) {
      return {
        rows: [{
          id: 11,
          nombre_completo: 'Usuario legado',
          correo: 'legado@example.test',
          password: 'password123',
          rol: 'Analista de Reclutamiento'
        }],
        rowCount: 1
      };
    }
    if (sql.includes('UPDATE Usuario SET password')) {
      upgradedPassword = params[0];
      return { rows: [], rowCount: 1 };
    }
    throw new Error('Consulta inesperada durante la prueba.');
  };

  const response = await request('/api/login', {
    method: 'POST',
    json: { correo: 'legado@example.test', password: 'password123' }
  });

  assert.equal(response.status, 200);
  assert.equal(isPasswordHash(upgradedPassword), true);
  assert.equal(await verifyPassword('password123', upgradedPassword), true);
  assert.equal(queryCalls.length, 2);
});

test('guarda con bcrypt las contraseñas de usuarios nuevos', async () => {
  let insertedPassword;
  queryHandler = async (sql, params) => {
    if (sql.includes('SELECT id FROM Usuario')) {
      return { rows: [], rowCount: 0 };
    }
    if (sql.includes('INSERT INTO Usuario')) {
      insertedPassword = params[2];
      return { rows: [{ id: 12, nombre_completo: 'Usuario nuevo' }], rowCount: 1 };
    }
    throw new Error('Consulta inesperada durante la prueba.');
  };

  const response = await request('/api/usuarios', {
    method: 'POST',
    json: {
      nombre_completo: 'Usuario nuevo',
      correo: 'nuevo@example.test',
      password: 'password123',
      rol_id: 2
    },
    token: createToken(4, 'Administrador académico')
  });

  assert.equal(response.status, 201);
  assert.equal(isPasswordHash(insertedPassword), true);
  assert.equal(await verifyPassword('password123', insertedPassword), true);
});

test('sirve Swagger UI con la especificación de la API', async () => {
  const response = await fetch(`${baseUrl}/api-docs/`);
  const html = await response.text();

  assert.equal(response.status, 200);
  assert.match(html, /swagger-ui/);
});
