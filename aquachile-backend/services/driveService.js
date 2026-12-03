const fs = require('fs');
const path = require('path');
const { google } = require('googleapis');

const CLIENT_CREDENTIALS_PATH = path.resolve(
  __dirname,
  '..',
  process.env.GOOGLE_OAUTH_CLIENT_FILE || 'google-oauth-client.json'
);

let driveClientPromise;

async function getDriveClient() {
  if (!driveClientPromise) {
    if (!process.env.GOOGLE_OAUTH_REFRESH_TOKEN) {
      throw new Error('Falta GOOGLE_OAUTH_REFRESH_TOKEN; ejecuta node scripts/authorizeGoogleDrive.js.');
    }

    const clientFile = JSON.parse(fs.readFileSync(CLIENT_CREDENTIALS_PATH, 'utf8'));
    const credentials = clientFile.web || clientFile.installed || clientFile;
    const redirectUri = process.env.GOOGLE_OAUTH_REDIRECT_URI
      || (credentials.redirect_uris && credentials.redirect_uris[0]);

    if (!credentials.client_id || !credentials.client_secret || !redirectUri) {
      throw new Error('El archivo del cliente OAuth de Google no tiene la configuración esperada.');
    }

    const auth = new google.auth.OAuth2(
      credentials.client_id,
      credentials.client_secret,
      redirectUri
    );
    auth.setCredentials({ refresh_token: process.env.GOOGLE_OAUTH_REFRESH_TOKEN });
    driveClientPromise = Promise.resolve(google.drive({ version: 'v3', auth }));
  }

  return driveClientPromise;
}

async function saveCvToDrive(file, applicantName) {
  const parentFolderId = process.env.GOOGLE_DRIVE_FOLDER_ID;
  if (!parentFolderId) {
    throw new Error('Falta configurar GOOGLE_DRIVE_FOLDER_ID.');
  }

  if (!file || !file.path || !file.originalname) {
    throw new Error('El archivo CV no es válido.');
  }

  if (typeof applicantName !== 'string' || !applicantName.trim()) {
    throw new Error('El nombre del postulante es obligatorio para guardar el CV.');
  }
  const folderName = applicantName.trim();

  const drive = await getDriveClient();
  const folderResponse = await drive.files.create({
    requestBody: {
      name: folderName,
      mimeType: 'application/vnd.google-apps.folder',
      parents: [parentFolderId]
    },
    fields: 'id',
    supportsAllDrives: true
  });

  const folderId = folderResponse.data.id;
  if (!folderId) {
    throw new Error('Google Drive no devolvió el identificador de la carpeta creada.');
  }

  await drive.files.create({
    requestBody: {
      name: file.originalname,
      parents: [folderId]
    },
    media: {
      mimeType: file.mimetype,
      body: fs.createReadStream(file.path)
    },
    fields: 'id',
    supportsAllDrives: true
  });
}

module.exports = { saveCvToDrive };