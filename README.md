# AquaChile Talentos

Aplicación web para gestionar postulaciones y el proceso de evaluación psicolaboral de candidatos. El sistema permite recibir postulaciones, revisar candidatos, solicitar y asignar evaluaciones, registrar resultados y consultar candidatos por estado.

## Funcionalidades

- Formularios de postulación interna y pública con carga de currículum.
- Análisis asistido de CV PDF con Gemini para generar etiquetas y preguntas de entrevista.
- Listado de candidatos en consideración con acceso a CV, correo y teléfono.
- Filtros de candidatos por etiquetas generadas por IA y preguntas sugeridas en la ficha de evaluación.
- Solicitud de evaluación psicolaboral para candidatos que aún no tienen una solicitud.
- Asignación de solicitudes pendientes a profesionales evaluadores.
- Eventos de Calendar para las entrevistas y una vista mensual de solo lectura.
- Registro de resultados de evaluación: aprobado o rechazado, con observaciones.
- Listas de candidatos aprobados y de descartados o reprobados.
- Los candidatos descartados o reprobados se muestran en su lista durante un mes; sus registros no se eliminan de la base de datos.
- Inicio de sesión, administración de usuarios, indicadores y dashboard.

## Tecnologias

- **Frontend:** React 18, TypeScript y React Router.
- **Backend:** Node.js y Express.
- **Seguridad de API:** JWT Bearer, bcrypt para contraseñas y Swagger UI/OpenAPI.
- **IA:** Google Gemini API con `gemini-2.5-flash`.
- **Base de datos:** PostgreSQL, accedida desde el backend con `pg`.
- **Archivos:** Multer guarda los CV en `aquachile-backend/uploads/cvs`.
- **Pruebas frontend:** Vitest y Testing Library.

## Requisitos

- Node.js y npm.
- PostgreSQL.
- Acceso a una base de datos PostgreSQL local.

## Estructura del proyecto

```text
aquachile-frontend/
  src/                            Aplicación React
    components/                   Barra superior y navegación
    pages/                        Formularios y pantallas del sistema
  package.json
database/
  Base de datos Postgre.sql       Esquema inicial de PostgreSQL y datos demo
aquachile-backend/
  server.js                       API Express
  db.js                           Configuración de conexión PostgreSQL
  .env.example                    Plantilla de configuración local
  migrations/                     Migraciones para bases existentes
  uploads/cvs/                    Archivos CV cargados localmente
```

## Configuracion de la base de datos

### Base existente

**No ejecutes `database/Base de datos Postgre.sql` sobre una base que ya contiene datos.** Ese script comienza eliminando las tablas con `DROP TABLE ... CASCADE`, por lo que borraría las tablas y sus registros.

Para actualizar una base existente:

1. Haz un respaldo de la base de datos.
2. Revisa las migraciones de `aquachile-backend/migrations` y aplica solamente las que aun no se hayan ejecutado, en orden por nombre:
   - `20261102_align_evaluacion_schema.sql`: agrega `observaciones` a `Evaluacion` si falta y, cuando existe la columna antigua `resultado`, copia sus datos a `resultado_general` donde corresponda.
   - `20261103_add_candidate_lifecycle.sql`: agrega `estado` y `fecha_cierre` a `Candidato` si faltan y clasifica candidatos con evaluaciones existentes.
   - `20261203_add_candidate_ai_insights.sql`: agrega las columnas JSONB para etiquetas y preguntas de IA si faltan.
3. No es necesario borrar ni recrear tablas.

Las migraciones usan operaciones condicionales para poder ejecutarse en esquemas que ya tengan algunas de las columnas. De todos modos, respalda la base antes de cualquier cambio.

### Base nueva de desarrollo

1. Crea una base de datos vacía en PostgreSQL.
2. Conéctate a esa base y ejecuta `database/Base de datos Postgre.sql`.
3. Ejecuta las migraciones disponibles en `aquachile-backend/migrations` en orden por nombre.

El esquema inicial incluye datos de demostración para cargos, roles y usuarios. Es un script de desarrollo que elimina las tablas existentes antes de crearlas; ejecútalo únicamente en una base desechable o nueva, nunca en una base que quieras conservar.

## Configurar y ejecutar el backend

Desde PowerShell, en la raiz del repositorio:

```powershell
cd aquachile-backend
Copy-Item .env.example .env
```

Edita `aquachile-backend/.env` con los datos de conexion de tu PostgreSQL:

```dotenv
DB_USER=tu_usuario_postgresql
DB_HOST=localhost
DB_NAME=nombre_de_tu_base
DB_PASSWORD=tu_contrasena_local
DB_PORT=5432
JWT_SECRET=secreto_aleatorio_de_al_al_menos_64_caracteres
JWT_EXPIRES_IN=1h
GEMINI_API_KEY=tu_clave_de_Gemini
```

Genera un secreto local para JWT (no reutilices el ejemplo ni lo subas a Git):

```powershell
node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"
```

Pega el resultado en `JWT_SECRET` dentro de `aquachile-backend/.env`. El inicio de sesión devuelve un JWT; el frontend lo guarda en `sessionStorage` por defecto (o en `localStorage` si se marca “Recordar este equipo”) y lo envía como `Authorization: Bearer <token>`. Las rutas de administración y evaluación también verifican el rol en el backend. La documentación interactiva está disponible en `http://localhost:3001/api-docs`.

El archivo `.env` contiene configuración local y está excluido de Git. No subas contraseñas ni credenciales al repositorio.

### Migrar contraseñas de una base existente

La columna `Usuario.password` ya admite los hashes bcrypt; no se necesita modificar el esquema. Después de respaldar la base, desde `aquachile-backend` ejecuta primero una revisión que no cambia datos:

```powershell
npm run migrate:passwords
```

Cuando confirmes el resultado, aplica la migración transaccional:

```powershell
npm run migrate:passwords -- --apply
```

El script reemplaza las contraseñas que aún no estén hasheadas, no muestra sus valores y puede volver a ejecutarse sin volver a hashear filas ya migradas. No se conecta ni modifica la base hasta que ejecutes explícitamente el comando con `--apply`. El login también convierte a bcrypt una contraseña antigua válida al iniciar sesión.

Al recibir un CV PDF, el backend lo envía a Gemini como `inlineData` junto con el cargo y guarda hasta 8 etiquetas y 5 preguntas sugeridas. La clave se usa únicamente en el backend. Los archivos DOC/DOCX siguen aceptándose para postular, pero no se analizan con IA. Si Gemini no está disponible, la postulación se guarda igualmente.

Instala dependencias e inicia el backend:

```powershell
npm install
npm start
```

Ejecuta estos comandos desde `aquachile-backend`. El API queda disponible en `http://localhost:3001`; puedes verificar la conexion con `GET http://localhost:3001/api/test-db`.

## Ejecutar el frontend

Abre otra terminal en la raiz del repositorio:

```powershell
cd aquachile-frontend
npm install
npm start
```

El frontend se inicia normalmente en `http://localhost:3000`. Mantén el backend ejecutándose en el puerto `3001` para que la aplicación pueda consultar la base de datos.

## API principal

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/api/test-db` | Comprueba la conexion con PostgreSQL. |
| `GET` | `/api/candidatos` | Lista candidatos en consideración. |
| `GET` | `/api/candidatos/aprobados` | Lista candidatos aprobados. |
| `GET` | `/api/candidatos/archivados` | Lista descartados o reprobados cerrados durante el último mes. |
| `GET` | `/api/calendario/eventos?mes=YYYY-MM` | Lista los eventos del calendario para el mes indicado. |
| `PATCH` | `/api/candidatos/:id/descartar` | Marca como descartado a un candidato sin solicitud. |
| `POST` | `/api/postulaciones` | Recibe una postulación pública con CV (sin autenticación). |
| `POST` | `/api/solicitudes` | Crea una solicitud o registra una postulación interna (JWT; administrador o reclutamiento). |
| `GET` | `/api/solicitudes/pendientes` | Lista solicitudes pendientes de asignación. |
| `GET` | `/api/usuarios/evaluadores` | Lista profesionales evaluadores. |
| `PUT` | `/api/solicitudes/asignar` | Asigna un evaluador a una solicitud. |
| `GET` | `/api/evaluaciones/asignadas` | Lista las evaluaciones del usuario autenticado; el administrador ve todas. |
| `POST` | `/api/evaluaciones` | Registra el resultado y finaliza la solicitud. |
| `GET` | `/api/dashboard-kpis` | Devuelve indicadores del dashboard. |
| `GET` | `/api/sidebar-metrics` | Devuelve indicadores de la barra lateral. |
| `POST` | `/api/login` | Inicia sesión. |
| `GET` | `/api/roles` | Lista roles disponibles. |
| `GET` | `/api/usuarios` | Lista usuarios. |
| `POST` | `/api/usuarios` | Crea un usuario. |

Las rutas privadas requieren el encabezado `Authorization: Bearer <token>` obtenido con `POST /api/login`, excepto las postulaciones públicas. Las solicitudes con archivos CV usan `multipart/form-data`. Los CV guardados localmente solo pueden descargarse con un JWT válido.

## Pruebas y compilación

Pruebas del backend, desde `aquachile-backend`:

```powershell
cd aquachile-backend
npm test
```

Pruebas y compilación del frontend, desde `aquachile-frontend`:

```powershell
cd aquachile-frontend
npm test -- --run
npm run build
```

## Equipo

- Richard Hernández
- Martín Rivas

## Notas para despliegue

El esquema incluye usuarios de demostración y el inicio de sesión corresponde a la implementación actual del proyecto. Antes de usar el sistema en producción, reemplaza o elimina las cuentas de demostración y revisa las medidas de seguridad, gestión de credenciales, almacenamiento de CV y configuración de base de datos.
