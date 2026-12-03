const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { google } = require('googleapis');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const backendDirectory = path.join(__dirname, '..');
const credentialsPath = path.resolve(
  backendDirectory,
  process.env.GOOGLE_OAUTH_CLIENT_FILE || 'google-oauth-client.json'
);
const redirectUri = process.env.GOOGLE_OAUTH_REDIRECT_URI
  || 'http://localhost:3001/oauth2/callback';
const envPath = path.join(backendDirectory, '.env');
const oauthScope = 'https://www.googleapis.com/auth/drive';

function readOAuthCredentials() {
  const clientFile = JSON.parse(fs.readFileSync(credentialsPath, 'utf8'));
  const credentials = clientFile.web || clientFile.installed || clientFile;
  const configuredRedirectUri = credentials.redirect_uris
    && credentials.redirect_uris.includes(redirectUri);

  if (!credentials.client_id || !credentials.client_secret || !configuredRedirectUri) {
    throw new Error('El cliente OAuth debe incluir el ID, secreto y URI de redireccionamiento configurada.');
  }

  return credentials;
}

function saveRefreshToken(refreshToken) {
  const existingEnv = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
  const tokenLine = `GOOGLE_OAUTH_REFRESH_TOKEN=${refreshToken}`;
  const tokenPattern = /^GOOGLE_OAUTH_REFRESH_TOKEN=.*$/m;
  const updatedEnv = tokenPattern.test(existingEnv)
    ? existingEnv.replace(tokenPattern, tokenLine)
    : `${existingEnv}${existingEnv && !existingEnv.endsWith('\n') ? '\n' : ''}${tokenLine}\n`;

  fs.writeFileSync(envPath, updatedEnv, { encoding: 'utf8', mode: 0o600 });
}

async function main() {
  const credentials = readOAuthCredentials();
  const oauthClient = new google.auth.OAuth2(
    credentials.client_id,
    credentials.client_secret,
    redirectUri
  );
  const state = crypto.randomBytes(32).toString('hex');
  const callbackPath = new URL(redirectUri).pathname;

  const server = http.createServer(async (request, response) => {
    const requestUrl = new URL(request.url, redirectUri);
    if (requestUrl.pathname !== callbackPath) {
      response.writeHead(404);
      response.end('No encontrado');
      return;
    }

    if (requestUrl.searchParams.get('state') !== state) {
      response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Estado OAuth no válido. Cierra esta ventana y vuelve a iniciar la autorización.');
      return;
    }

    const authorizationError = requestUrl.searchParams.get('error');
    if (authorizationError) {
      response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Autorización cancelada o rechazada. Puedes cerrar esta ventana.');
      console.error('Google no completó la autorización de Drive.');
      server.close();
      return;
    }

    const authorizationCode = requestUrl.searchParams.get('code');
    if (!authorizationCode) {
      response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Google no devolvió un código de autorización.');
      server.close();
      return;
    }

    try {
      const { tokens } = await oauthClient.getToken(authorizationCode);
      if (!tokens.refresh_token) {
        throw new Error('Google no devolvió un refresh token. Vuelve a autorizar con consentimiento.');
      }

      saveRefreshToken(tokens.refresh_token);
      response.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Autorización completada. El token se guardó localmente en .env; puedes cerrar esta ventana.');
      console.log('Autorización completada. El refresh token se guardó en .env y no se mostró en pantalla.');
      server.close();
    } catch (error) {
      response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('No se pudo completar la autorización. Revisa la terminal para ver el error.');
      console.error('No se pudo completar la autorización OAuth:', error.message);
      server.close();
    }
  });

  server.on('error', (error) => {
    if (error.code === 'EADDRINUSE') {
      console.error('El puerto 3001 está ocupado. Detén el backend antes de ejecutar este script.');
    } else {
      console.error('No se pudo iniciar el callback OAuth:', error.message);
    }
    process.exitCode = 1;
  });

  const authorizationUrl = oauthClient.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: [oauthScope],
    state
  });

  const callbackUrl = new URL(redirectUri);
  server.listen(Number(callbackUrl.port) || 80, callbackUrl.hostname, () => {
    console.log('Abre esta URL en el navegador e inicia sesión con la cuenta propietaria de la carpeta de Drive:');
    console.log(authorizationUrl);
    console.log('Al finalizar, el refresh token se guardará en .env sin mostrarse.');
  });
}

main().catch((error) => {
  console.error('No se pudo iniciar la autorización de Drive:', error.message);
  process.exitCode = 1;
});
