const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');
const { after, beforeEach, test } = require('node:test');

const servicePath = path.resolve(__dirname, 'calendarService.js');
const previousCalendarId = process.env.GOOGLE_CALENDAR_ID;
process.env.GOOGLE_CALENDAR_ID = 'test-calendar-id';

const state = {
  authOptions: null,
  calendarOptions: null,
  insertCalls: [],
  deleteCalls: [],
  listCalls: [],
  insertResponses: [],
  listResponses: []
};
const googleMock = {
  auth: {
    GoogleAuth: class {
      constructor(options) {
        state.authOptions = options;
      }
    }
  },
  calendar: (options) => {
    state.calendarOptions = options;
    return {
      events: {
        insert: async (request) => {
          state.insertCalls.push(request);
          const response = state.insertResponses.shift();
          if (response instanceof Error) throw response;
          return response || { data: { id: 'test-event-id' } };
        },
        delete: async (request) => {
          state.deleteCalls.push(request);
        },
        list: async (request) => {
          state.listCalls.push(request);
          const response = state.listResponses.shift();
          if (response instanceof Error) throw response;
          return response || { data: { items: [] } };
        }
      }
    };
  }
};

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (parent && path.resolve(parent.filename) === servicePath) {
    if (request === 'dotenv') return { config: () => ({}) };
    if (request === 'googleapis') return { google: googleMock };
  }
  return originalLoad.call(this, request, parent, isMain);
};
const calendarService = require('./calendarService');
Module._load = originalLoad;

beforeEach(() => {
  calendarService.calendarId = 'test-calendar-id';
  state.insertCalls.length = 0;
  state.deleteCalls.length = 0;
  state.listCalls.length = 0;
  state.insertResponses.length = 0;
  state.listResponses.length = 0;
});

after(() => {
  if (previousCalendarId === undefined) delete process.env.GOOGLE_CALENDAR_ID;
  else process.env.GOOGLE_CALENDAR_ID = previousCalendarId;
  calendarService.calendarId = previousCalendarId;
});

test('crea una entrevista con zona horaria de Santiago y devuelve el evento', async () => {
  const event = { id: 'event-1', summary: 'Entrevista' };
  state.insertResponses.push({ data: event });

  const result = await calendarService.crearEntrevista({
    titulo: 'Evaluador y postulante',
    descripcion: 'Entrevista para Analista',
    fechaInicio: '2026-12-10T10:00:00',
    fechaFin: '2026-12-10T11:00:00'
  });

  assert.deepEqual(result, event);
  assert.equal(state.calendarOptions.version, 'v3');
  assert.deepEqual(state.authOptions.scopes, [
    'https://www.googleapis.com/auth/calendar.events'
  ]);
  assert.deepEqual(state.insertCalls[0], {
    calendarId: 'test-calendar-id',
    requestBody: {
      summary: 'Evaluador y postulante',
      description: 'Entrevista para Analista',
      start: {
        dateTime: '2026-12-10T10:00:00',
        timeZone: 'America/Santiago'
      },
      end: {
        dateTime: '2026-12-10T11:00:00',
        timeZone: 'America/Santiago'
      }
    }
  });
});

test('elimina un evento con el calendario y su identificador', async () => {
  await calendarService.eliminarEntrevista('event-2');

  assert.deepEqual(state.deleteCalls, [{
    calendarId: 'test-calendar-id',
    eventId: 'event-2'
  }]);
});

test('lista eventos de todas las páginas y conserva sus parámetros de consulta', async () => {
  state.listResponses.push(
    { data: { items: [{ id: 'event-1' }], nextPageToken: 'next-page' } },
    { data: { items: [{ id: 'event-2' }] } }
  );
  const range = {
    timeMin: '2026-12-01T00:00:00.000Z',
    timeMax: '2027-01-01T00:00:00.000Z'
  };

  const result = await calendarService.listarEventos(range);

  assert.deepEqual(result, [{ id: 'event-1' }, { id: 'event-2' }]);
  assert.equal(state.listCalls.length, 2);
  assert.deepEqual(state.listCalls[0], {
    calendarId: 'test-calendar-id',
    ...range,
    maxResults: 2500,
    singleEvents: true,
    orderBy: 'startTime',
    timeZone: 'America/Santiago',
    pageToken: undefined
  });
  assert.equal(state.listCalls[1].pageToken, 'next-page');
});

test('rechaza operaciones cuando falta la configuración requerida', async () => {
  calendarService.calendarId = '';
  await assert.rejects(
    calendarService.crearEntrevista({
      titulo: 'Entrevista',
      descripcion: '',
      fechaInicio: '2026-12-10T10:00:00',
      fechaFin: '2026-12-10T11:00:00'
    }),
    /GOOGLE_CALENDAR_ID no está configurado/
  );
  await assert.rejects(
    calendarService.listarEventos({ timeMin: 'start', timeMax: 'end' }),
    /GOOGLE_CALENDAR_ID no está configurado/
  );
  await assert.rejects(
    calendarService.eliminarEntrevista(''),
    /sin calendario e identificador/
  );
  assert.equal(state.insertCalls.length, 0);
  assert.equal(state.listCalls.length, 0);
  assert.equal(state.deleteCalls.length, 0);
});

test('propaga errores del proveedor al crear eventos', async () => {
  state.insertResponses.push(new Error('Calendar API failed'));

  await assert.rejects(
    calendarService.crearEntrevista({
      titulo: 'Entrevista',
      descripcion: '',
      fechaInicio: '2026-12-10T10:00:00',
      fechaFin: '2026-12-10T11:00:00'
    }),
    /Calendar API failed/
  );
});
