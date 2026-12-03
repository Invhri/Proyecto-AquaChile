const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const { once } = require('node:events');
const { after, before, beforeEach, test } = require('node:test');

let queryHandler = async () => ({ rows: [], rowCount: 0 });
const queryCalls = [];
const poolMock = {
  query: (...args) => {
    queryCalls.push({ sql: args[0], params: args[1] });
    return queryHandler(...args);
  }
};
const serviceMocks = {
  resendService: {
    sendEmail: async () => {},
    sendNonSelectionEmail: async () => true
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
  queryHandler = async () => ({ rows: [], rowCount: 0 });
  uploadedFilePath = undefined;
  serviceMocks.aiService.analyzeCandidate = async () => null;
  serviceMocks.driveService.saveCvToDrive = async () => {};
  serviceMocks.resendService.sendEmail = async () => {};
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

async function request(route, { method = 'GET', json, body } = {}) {
  const headers = {};
  let requestBody = body;
  if (json !== undefined) {
    headers['Content-Type'] = 'application/json';
    requestBody = JSON.stringify(json);
  }

  const response = await fetch(`${baseUrl}${route}`, { method, headers, body: requestBody });
  return { status: response.status, body: await response.json() };
}

test('devuelve las evaluaciones en proceso al administrador', async () => {
  const evaluations = [{
    id: 12,
    candidato_nombre: 'Candidato de prueba',
    cargo: 'Analista',
    fecha_asignacion: '03-12-2026'
  }];
  queryHandler = async () => ({ rows: evaluations, rowCount: evaluations.length });

  const response = await request(
    '/api/evaluaciones/asignadas?correo=admin%40aquachile.cl'
  );

  assert.equal(response.status, 200);
  assert.deepEqual(response.body, evaluations);
  assert.match(queryCalls[0].sql, /s\.estado = 'En proceso'/);
  assert.match(queryCalls[0].sql, /viewer_role\.nombre = 'Administrador académico'/);
  assert.deepEqual(queryCalls[0].params, ['admin@aquachile.cl']);
});

test('devuelve candidatos activos junto con el indicador de solicitud', async () => {
  const candidates = [{
    id: 8,
    nombre_completo: 'Candidato de prueba',
    tiene_solicitud: true
  }];
  queryHandler = async () => ({ rows: candidates, rowCount: candidates.length });

  const response = await request('/api/candidatos');

  assert.equal(response.status, 200);
  assert.deepEqual(response.body, candidates);
  assert.match(queryCalls[0].sql, /EXISTS\(SELECT 1 FROM Solicitud/);
  assert.match(queryCalls[0].sql, /as tiene_solicitud/i);
});

test('rechaza crear una solicitud si el candidato ya tiene una solicitud', async () => {
  const response = await request('/api/solicitudes', {
    method: 'POST',
    json: { candidato_id: 8 }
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
    const response = await request('/api/solicitudes', { method: 'POST', body: form });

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
