const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');
const { after, beforeEach, test } = require('node:test');

const servicePath = path.resolve(__dirname, 'resendService.js');
const savedEnv = {
  apiKey: process.env.RESEND_API_KEY,
  from: process.env.RESEND_FROM_EMAIL
};
process.env.RESEND_API_KEY = 'test-resend-key';
process.env.RESEND_FROM_EMAIL = 'AquaChile Tests <tests@example.test>';

const state = {
  apiKeys: [],
  emailCalls: [],
  responses: []
};
class ResendMock {
  constructor(apiKey) {
    state.apiKeys.push(apiKey);
    this.emails = {
      send: async (email) => {
        state.emailCalls.push(email);
        const response = state.responses.shift();
        if (response instanceof Error) throw response;
        return response || { data: { id: 'test-email-id' }, error: null };
      }
    };
  }
}

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (parent && path.resolve(parent.filename) === servicePath) {
    if (request === 'dotenv') return { config: () => ({}) };
    if (request === 'resend') return { Resend: ResendMock };
  }
  return originalLoad.call(this, request, parent, isMain);
};
const resendService = require('./resendService');
Module._load = originalLoad;

beforeEach(() => {
  resendService.apiKey = 'test-resend-key';
  state.apiKeys.length = 0;
  state.emailCalls.length = 0;
  state.responses.length = 0;
});

after(() => {
  if (savedEnv.apiKey === undefined) delete process.env.RESEND_API_KEY;
  else process.env.RESEND_API_KEY = savedEnv.apiKey;
  if (savedEnv.from === undefined) delete process.env.RESEND_FROM_EMAIL;
  else process.env.RESEND_FROM_EMAIL = savedEnv.from;
});

test('envía la confirmación usando la plantilla y escapa los valores HTML', async () => {
  const result = await resendService.sendEmail({
    to: 'candidate@example.test',
    subject: 'Confirmación',
    name: '<Ana &>',
    message: '<script>alert("x")</script>'
  });

  assert.deepEqual(result, { id: 'test-email-id' });
  assert.equal(state.apiKeys[0], 'test-resend-key');
  assert.equal(state.emailCalls[0].from, 'AquaChile Tests <tests@example.test>');
  assert.deepEqual(state.emailCalls[0].to, ['candidate@example.test']);
  assert.equal(state.emailCalls[0].subject, 'Confirmación');
  assert.match(state.emailCalls[0].html, /&lt;Ana &amp;&gt;/);
  assert.match(state.emailCalls[0].html, /&lt;script&gt;alert\(&quot;x&quot;\)&lt;\/script&gt;/);
  assert.doesNotMatch(state.emailCalls[0].html, /<script>alert/);
});

test('envía los detalles de entrevista y devuelve true si Resend acepta el correo', async () => {
  const result = await resendService.sendInterviewEmail({
    to: 'candidate@example.test',
    candidateName: 'Ana',
    evaluatorName: 'Luis',
    cargo: 'Analista',
    fecha: '10/12/2026',
    hora: '10:00'
  });

  assert.equal(result, true);
  assert.equal(state.emailCalls[0].subject, 'Detalles de tu evaluación - AquaChile');
  assert.match(state.emailCalls[0].html, /10\/12\/2026/);
  assert.match(state.emailCalls[0].html, /10:00/);
  assert.match(state.emailCalls[0].html, /Analista/);
  assert.match(state.emailCalls[0].html, /Luis/);
});

test('envía el correo de no selección con la plantilla correspondiente', async () => {
  const result = await resendService.sendNonSelectionEmail({
    to: 'candidate@example.test',
    candidateName: 'Ana'
  });

  assert.equal(result, true);
  assert.equal(state.emailCalls[0].subject, 'Actualización sobre tu postulación - AquaChile');
  assert.match(state.emailCalls[0].html, /Hola <strong>Ana<\/strong>/);
});

test('envía el correo de selección con el nombre y cargo del candidato', async () => {
  const result = await resendService.sendSelectionEmail({
    to: 'candidate@example.test',
    candidateName: 'Ana',
    cargo: 'Analista'
  });

  assert.equal(result, true);
  assert.equal(state.emailCalls[0].subject, 'Felicitaciones por tu selección - AquaChile');
  assert.deepEqual(state.emailCalls[0].to, ['candidate@example.test']);
  assert.match(state.emailCalls[0].html, /Hola <strong>Ana<\/strong>/);
  assert.match(state.emailCalls[0].html, /<strong>Analista<\/strong>/);
});

test('reporta la falta de API key y los errores de envío directo', async () => {
  resendService.apiKey = '';
  await assert.rejects(
    resendService.sendEmail({
      to: 'candidate@example.test',
      subject: 'Confirmación',
      name: 'Ana',
      message: 'Recibimos tu postulación.'
    }),
    /RESEND_API_KEY no está configurada/
  );
  assert.equal(state.emailCalls.length, 0);

  resendService.apiKey = 'test-resend-key';
  state.responses.push({ data: null, error: { message: 'Recipient is not verified' } });
  await assert.rejects(
    resendService.sendEmail({
      to: 'candidate@example.test',
      subject: 'Confirmación',
      name: 'Ana',
      message: 'Recibimos tu postulación.'
    }),
    /Recipient is not verified/
  );
});

test('los correos de mejor esfuerzo devuelven false y registran errores de Resend', async () => {
  state.responses.push({ data: null, error: { message: 'Recipient is not verified' } });
  const originalConsoleError = console.error;
  const loggedErrors = [];
  console.error = (...args) => loggedErrors.push(args);

  try {
    const result = await resendService.sendNonSelectionEmail({
      to: 'candidate@example.test',
      candidateName: 'Ana'
    });

    assert.equal(result, false);
    assert.equal(loggedErrors.length, 1);
    assert.match(loggedErrors[0][0], /correo de no selección/);
  } finally {
    console.error = originalConsoleError;
  }
});

test('el correo de selección devuelve false y registra el error de Resend sin propagarlo', async () => {
  state.responses.push({ data: null, error: { message: 'Recipient is not verified' } });
  const originalConsoleError = console.error;
  const loggedErrors = [];
  console.error = (...args) => loggedErrors.push(args);

  try {
    const result = await resendService.sendSelectionEmail({
      to: 'candidate@example.test',
      candidateName: 'Ana',
      cargo: 'Analista'
    });

    assert.equal(result, false);
    assert.equal(loggedErrors.length, 1);
    assert.match(loggedErrors[0][0], /correo de selección/);
  } finally {
    console.error = originalConsoleError;
  }
});
