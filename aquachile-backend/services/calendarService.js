const { google } = require('googleapis');
const path = require('path');
require('dotenv').config();

class CalendarService {
  constructor() {
    const auth = new google.auth.GoogleAuth({
      keyFile: path.join(__dirname, '../google-credentials.json'),
      scopes: ['https://www.googleapis.com/auth/calendar.events'],
    });

    this.calendar = google.calendar({ version: 'v3', auth });
    this.calendarId = process.env.GOOGLE_CALENDAR_ID;
  }

  async crearEntrevista({ titulo, descripcion, fechaInicio, fechaFin }) {
    if (!this.calendarId) {
      throw new Error('GOOGLE_CALENDAR_ID no está configurado.');
    }

    const evento = {
      summary: titulo,
      description: descripcion,
      start: {
        dateTime: fechaInicio, // Formato ISO: '2026-12-10T10:00:00-03:00'
        timeZone: 'America/Santiago',
      },
      end: {
        dateTime: fechaFin,
        timeZone: 'America/Santiago',
      },
    };

    const response = await this.calendar.events.insert({
      calendarId: this.calendarId,
      requestBody: evento,
    });

    return response.data;
  }

  async eliminarEntrevista(eventId) {
    if (!this.calendarId || !eventId) {
      throw new Error('No se puede eliminar el evento de Calendar sin calendario e identificador.');
    }

    await this.calendar.events.delete({
      calendarId: this.calendarId,
      eventId,
    });
  }

  async listarEventos({ timeMin, timeMax }) {
    if (!this.calendarId) {
      throw new Error('GOOGLE_CALENDAR_ID no está configurado.');
    }

    const eventos = [];
    let pageToken;

    do {
      const response = await this.calendar.events.list({
        calendarId: this.calendarId,
        timeMin,
        timeMax,
        maxResults: 2500,
        singleEvents: true,
        orderBy: 'startTime',
        timeZone: 'America/Santiago',
        pageToken
      });

      eventos.push(...(response.data.items || []));
      pageToken = response.data.nextPageToken;
    } while (pageToken);

    return eventos;
  }
}

module.exports = new CalendarService();