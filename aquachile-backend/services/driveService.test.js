const assert = require('node:assert/strict');
const realFs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const { after, beforeEach, test } = require('node:test');

const servicePath = path.resolve(__dirname, 'driveService.js');
const savedEnv = {
  clientFile: process.env.GOOGLE_OAUTH_CLIENT_FILE,
  refreshToken: process.env.GOOGLE_OAUTH_REFRESH_TOKEN,
  folderId: process.env.GOOGLE_DRIVE_FOLDER_ID
};
process.env.GOOGLE_OAUTH_CLIENT_FILE = 'mock-google-oauth.json';

const state = {
  oauthOptions: null,
  oauthCredentials: null,
  driveOptions: null,
  credentialReads: [],
  createCalls: [],
  responses: []
};
const credentials = {
  web: {
    client_id: 'test-client-id',
    client_secret: 'test-client-secret',
    redirect_uris: ['https://example.test/oauth/callback']
  }
};
const readStream = { stream: 'mock-cv-stream' };
const fsMock = new Proxy(realFs, {
  get(target, property) {
    if (property === 'readFileSync') {
      return (filePath, encoding) => {
        state.credentialReads.push({ filePath, encoding });
        return JSON.stringify(credentials);
      };
    }
    if (property === 'createReadStream') {
      return () => readStream;
    }
    return Reflect.get(target, property, target);
  }
});
const googleMock = {
  auth: {
    OAuth2: class {
      constructor(...options) {
        state.oauthOptions = options;
      }

      setCredentials(credentialsValue) {
        state.oauthCredentials = credentialsValue;
      }
    }
  },
  drive: (options) => {
    state.driveOptions = options;
    return {
      files: {
        create: async (request) => {
          state.createCalls.push(request);
          const response = state.responses.shift();
          if (response instanceof Error) throw response;
          return response || { data: { id: 'mock-file-id' } };
        }
      }
    };
  }
};

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (parent && path.resolve(parent.filename) === servicePath) {
    if (request === 'fs') return fsMock;
    if (request === 'googleapis') return { google: googleMock };
  }
  return originalLoad.call(this, request, parent, isMain);
};
const { saveCvToDrive } = require('./driveService');
Module._load = originalLoad;

beforeEach(() => {
  process.env.GOOGLE_DRIVE_FOLDER_ID = 'root-folder-id';
  process.env.GOOGLE_OAUTH_REFRESH_TOKEN = 'test-refresh-token';
  state.oauthOptions = null;
  state.oauthCredentials = null;
  state.driveOptions = null;
  state.credentialReads.length = 0;
  state.createCalls.length = 0;
  state.responses.length = 0;
});

after(() => {
  if (savedEnv.clientFile === undefined) delete process.env.GOOGLE_OAUTH_CLIENT_FILE;
  else process.env.GOOGLE_OAUTH_CLIENT_FILE = savedEnv.clientFile;
  if (savedEnv.refreshToken === undefined) delete process.env.GOOGLE_OAUTH_REFRESH_TOKEN;
  else process.env.GOOGLE_OAUTH_REFRESH_TOKEN = savedEnv.refreshToken;
  if (savedEnv.folderId === undefined) delete process.env.GOOGLE_DRIVE_FOLDER_ID;
  else process.env.GOOGLE_DRIVE_FOLDER_ID = savedEnv.folderId;
});

const validFile = {
  path: 'C:\\mock\\cv.pdf',
  originalname: 'cv.pdf',
  mimetype: 'application/pdf'
};

test('requiere la carpeta raíz configurada en Drive', async () => {
  delete process.env.GOOGLE_DRIVE_FOLDER_ID;

  await assert.rejects(
    saveCvToDrive(validFile, 'Postulante'),
    /Falta configurar GOOGLE_DRIVE_FOLDER_ID/
  );
  assert.equal(state.createCalls.length, 0);
});

test('requiere el refresh token OAuth antes de crear el cliente de Drive', async () => {
  delete process.env.GOOGLE_OAUTH_REFRESH_TOKEN;

  await assert.rejects(
    saveCvToDrive(validFile, 'Postulante'),
    /Falta GOOGLE_OAUTH_REFRESH_TOKEN/
  );
  assert.equal(state.driveOptions, null);
});

test('rechaza archivos o nombres de postulante inválidos', async () => {
  await assert.rejects(saveCvToDrive(null, 'Postulante'), /El archivo CV no es válido/);
  await assert.rejects(saveCvToDrive(validFile, '  '), /El nombre del postulante es obligatorio/);
  assert.equal(state.createCalls.length, 0);
});

test('crea una carpeta para el postulante y sube su CV dentro', async () => {
  state.responses.push(
    { data: { id: 'applicant-folder-id' } },
    { data: { id: 'uploaded-cv-id' } }
  );

  await saveCvToDrive(validFile, '  Ana Pérez  ');

  assert.deepEqual(state.oauthOptions, [
    'test-client-id',
    'test-client-secret',
    'https://example.test/oauth/callback'
  ]);
  assert.deepEqual(state.oauthCredentials, { refresh_token: 'test-refresh-token' });
  assert.equal(state.driveOptions.version, 'v3');
  assert.equal(
    state.credentialReads[0].filePath,
    path.resolve(__dirname, '..', 'mock-google-oauth.json')
  );
  assert.deepEqual(state.createCalls[0].requestBody, {
    name: 'Ana Pérez',
    mimeType: 'application/vnd.google-apps.folder',
    parents: ['root-folder-id']
  });
  assert.equal(state.createCalls[0].supportsAllDrives, true);
  assert.deepEqual(state.createCalls[1].requestBody, {
    name: 'cv.pdf',
    parents: ['applicant-folder-id']
  });
  assert.equal(state.createCalls[1].media.mimeType, 'application/pdf');
  assert.equal(state.createCalls[1].media.body, readStream);
  assert.equal(state.createCalls[1].supportsAllDrives, true);
});

test('falla explícitamente si Drive no devuelve el ID de la carpeta', async () => {
  state.responses.push({ data: {} });

  await assert.rejects(
    saveCvToDrive(validFile, 'Postulante'),
    /Google Drive no devolvió el identificador de la carpeta creada/
  );
  assert.equal(state.createCalls.length, 1);
});

test('propaga errores al subir el archivo a Drive', async () => {
  state.responses.push(
    { data: { id: 'applicant-folder-id' } },
    new Error('Drive upload failed')
  );

  await assert.rejects(saveCvToDrive(validFile, 'Postulante'), /Drive upload failed/);
});
