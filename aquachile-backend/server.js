const express = require('express');
const cors = require('cors');
const pool = require('./db');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
require('dotenv').config();
const swaggerUi = require('swagger-ui-express');
const swaggerDocument = require('./docs/openapi.json');
const { authenticateToken, authorizeRoles, createAccessToken } = require('./middleware/auth');
const { hashPassword, isPasswordHash, verifyPassword } = require('./services/passwordService');
const resendService = require('./services/resendService');
const aiService = require('./services/aiService');
const driveService = require('./services/driveService');
const calendarService = require('./services/calendarService');

const app = express();
app.use(cors());
app.use(express.json());
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));

// ==========================================
// CONFIGURACIÓN DE MULTER (ARCHIVOS Y CVS)
// ==========================================
// Crear la carpeta si no existe automáticamente
const cvDir = path.join(__dirname, 'uploads', 'cvs');
if (!fs.existsSync(cvDir)) {
  fs.mkdirSync(cvDir, { recursive: true });
}

// Los CV contienen datos personales y solo deben descargarse con una sesión válida.
app.use('/uploads', authenticateToken, express.static(path.join(__dirname, 'uploads')));

// Configuración de Multer para renombrar y guardar el archivo
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, cvDir);
  },
  filename: function (req, file, cb) {
    // Agregamos la fecha al nombre para evitar que se sobrescriban archivos con el mismo nombre
    cb(null, Date.now() + '-' + file.originalname.replace(/\s+/g, '_'));
  }
});
const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 }
});

function handleCvUpload(req, res, next) {
  upload.single('cv')(req, res, (error) => {
    if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: 'El CV no puede superar 5 MB.' });
    }
    if (error) return next(error);
    next();
  });
}

const evaluationDurationMinutes = 60;

function getEvaluationSchedule(fecha, hora) {
  if (
    typeof fecha !== 'string'
    || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)
    || typeof hora !== 'string'
    || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(hora)
  ) {
    return null;
  }

  const start = new Date(`${fecha}T${hora}:00.000Z`);
  if (Number.isNaN(start.getTime()) || start.toISOString().slice(0, 16) !== `${fecha}T${hora}`) {
    return null;
  }

  const end = new Date(start.getTime() + evaluationDurationMinutes * 60 * 1000);
  return {
    fechaInicio: start.toISOString().slice(0, 19),
    fechaFin: end.toISOString().slice(0, 19),
    fechaTexto: `${fecha.slice(8, 10)}/${fecha.slice(5, 7)}/${fecha.slice(0, 4)}`
  };
}

function getCalendarMonthRange(month) {
  if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    return null;
  }

  const [year, monthNumber] = month.split('-').map(Number);
  const monthStart = Date.UTC(year, monthNumber - 1, 1);
  const nextMonthStart = Date.UTC(year, monthNumber, 1);
  const dayInMilliseconds = 24 * 60 * 60 * 1000;

  return {
    timeMin: new Date(monthStart - dayInMilliseconds).toISOString(),
    timeMax: new Date(nextMonthStart + dayInMilliseconds).toISOString()
  };
}

// ==========================================
// ENDPOINTS
// ==========================================

const recruiterRoles = ['Administrador académico', 'Analista de Reclutamiento'];
const evaluationRoles = ['Administrador académico', 'Profesional Evaluador'];

async function processCandidateApplication(req, res) {
  try {
    const { nombreCandidato, correoCandidato, telefonoCandidato, nombreCargo, origen } = req.body;
    const cvFileName = req.file ? req.file.filename : null;

    if (!cvFileName) {
      return res.status(400).json({ error: 'El archivo CV es obligatorio' });
    }

    const cargoRes = await pool.query('SELECT id FROM Cargo WHERE nombre = $1', [nombreCargo]);
    if (cargoRes.rows.length === 0) {
      return res.status(400).json({ error: 'El cargo seleccionado no existe en la base de datos' });
    }
    const cargoId = cargoRes.rows[0].id;

    await driveService.saveCvToDrive(req.file, nombreCandidato);

    const candidateInsert = await pool.query(
      `INSERT INTO Candidato (nombre_completo, correo, telefono, ruta_cv, origen, Cargo_id)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [nombreCandidato, correoCandidato, telefonoCandidato, cvFileName, origen || 'Externo', cargoId]
    );

    let aiAnalysisComplete = false;
    let aiAnalysisMessage = 'El análisis con IA está disponible para CV en PDF.';
    try {
      const insights = await aiService.analyzeCandidate({
        file: req.file,
        cargo: nombreCargo
      });

      if (insights) {
        await pool.query(
          `UPDATE Candidato
           SET etiquetas_ia = $1::jsonb, preguntas_ia = $2::jsonb
           WHERE id = $3`,
          [
            JSON.stringify(insights.etiquetas),
            JSON.stringify(insights.preguntas),
            candidateInsert.rows[0].id
          ]
        );
        aiAnalysisComplete = true;
      }
    } catch (aiError) {
      aiAnalysisMessage = 'No se pudo completar el análisis automático.';
      console.error('La postulación se guardó, pero no se pudo completar el análisis de IA:', aiError.message);
    }

    let emailSent = true;
    try {
      await resendService.sendEmail({
        to: correoCandidato,
        subject: 'Confirmación de postulación - AquaChile',
        name: nombreCandidato,
        message: `Hemos recibido tu postulación para el cargo ${nombreCargo}. Nuestro equipo revisará tus antecedentes y se pondrá en contacto contigo.`
      });
    } catch (emailError) {
      emailSent = false;
      console.error('La postulación se guardó, pero no se pudo enviar el correo de confirmación:', emailError.message);
    }

    return res.status(201).json({
      message: 'Postulación y CV guardados con éxito en la base general',
      emailSent,
      aiAnalysisComplete,
      ...(!aiAnalysisComplete ? { aiAnalysisMessage } : {})
    });
  } catch (err) {
    console.error('Error al procesar la solicitud:', err.message);
    return res.status(500).json({ error: 'Error del servidor al procesar la solicitud' });
  }
}

app.get('/api/test-db', authenticateToken, authorizeRoles('Administrador académico'), async (req, res) => {
  try {
    const result = await pool.query('SELECT NOW()');
    res.json({ mensaje: 'Conexión exitosa a PostgreSQL', tiempo: result.rows[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/calendario/eventos', authenticateToken, async (req, res) => {
  const dateRange = getCalendarMonthRange(req.query.mes);
  if (!dateRange) {
    return res.status(400).json({ error: 'El mes debe tener el formato YYYY-MM.' });
  }

  try {
    const eventos = await calendarService.listarEventos(dateRange);
    res.json(eventos.map((evento) => ({
      id: evento.id,
      summary: evento.summary,
      description: evento.description,
      start: evento.start,
      end: evento.end
    })));
  } catch (err) {
    console.error('Error al consultar eventos de Calendar:', err.message);
    res.status(500).json({ error: 'No se pudo cargar el calendario.' });
  }
});

// GET /api/candidatos - Obtiene el directorio de candidatos general con el flag de si tiene solicitud
app.get('/api/candidatos', authenticateToken, authorizeRoles(...recruiterRoles), async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT c.id, c.nombre_completo, c.correo, c.telefono, c.origen, c.ruta_cv,
             c.etiquetas_ia, cg.nombre AS cargo_postulado,
             EXISTS(SELECT 1 FROM Solicitud s WHERE s.Candidato_id = c.id) as tiene_solicitud
      FROM Candidato c 
      INNER JOIN Cargo cg ON c.Cargo_id = cg.id 
      WHERE c.estado = 'En consideración'
      ORDER BY c.id DESC
    `);
    res.json(result.rows);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ error: 'Error al obtener candidatos' });
  }
});

// GET /api/candidatos/aprobados - Candidatos que aprobaron la evaluación psicolaboral
app.get('/api/candidatos/aprobados', authenticateToken, authorizeRoles(...recruiterRoles), async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT c.id, c.nombre_completo, c.correo, c.telefono, c.origen, c.ruta_cv, c.etiquetas_ia,
             cg.nombre AS cargo_postulado
      FROM Candidato c
      INNER JOIN Cargo cg ON c.Cargo_id = cg.id
      WHERE c.estado = 'Aprobado'
      ORDER BY c.id DESC
    `);
    res.json(result.rows);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ error: 'Error al obtener candidatos aprobados' });
  }
});

// POST /api/solicitudes - Genera la solicitud de evaluación (y el candidato si viene desde el formulario)
app.post(
  '/api/postulaciones',
  handleCvUpload,
  (req, res, next) => {
    if (req.body.origen !== 'Externo' || !req.file) {
      return res.status(400).json({ error: 'La postulación pública requiere un CV y origen Externo.' });
    }
    return next();
  },
  processCandidateApplication
);

app.post(
  '/api/solicitudes',
  authenticateToken,
  authorizeRoles(...recruiterRoles),
  handleCvUpload,
  async (req, res) => {
    try {
      if (req.body.candidato_id) {
        const nuevaSolicitud = await pool.query(
          `INSERT INTO Solicitud (fecha_creacion, estado, Candidato_id)
           SELECT CURRENT_DATE, 'Pendiente', c.id
           FROM Candidato c
           WHERE c.id = $1
             AND c.estado = 'En consideración'
             AND NOT EXISTS (
               SELECT 1 FROM Solicitud s WHERE s.Candidato_id = c.id
             )
           RETURNING *`,
          [req.body.candidato_id]
        );
        if (nuevaSolicitud.rowCount === 0) {
          return res.status(409).json({
            error: 'El candidato ya tiene una solicitud o no está en consideración.'
          });
        }
        return res.status(201).json(nuevaSolicitud.rows[0]);
      }

      if (req.file && req.body.origen !== 'Interno') {
        return res.status(400).json({ error: 'Las postulaciones internas deben indicar origen Interno.' });
      }
      return processCandidateApplication(req, res);
    } catch (err) {
      console.error('Error al procesar la solicitud:', err.message);
      return res.status(500).json({ error: 'Error del servidor al procesar la solicitud' });
    }
  }
);

// GET /api/candidatos/archivados - Descartados o reprobados durante el último mes
app.get('/api/candidatos/archivados', authenticateToken, authorizeRoles(...recruiterRoles), async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT c.id, c.nombre_completo, c.correo, c.telefono, c.origen, c.ruta_cv,
             c.estado, c.etiquetas_ia,
             TO_CHAR(c.fecha_cierre, 'DD-MM-YYYY') AS fecha_cierre,
             cg.nombre AS cargo_postulado
      FROM Candidato c
      INNER JOIN Cargo cg ON c.Cargo_id = cg.id
      WHERE c.estado IN ('Descartado', 'Reprobado')
        AND c.fecha_cierre >= CURRENT_DATE - INTERVAL '1 month'
      ORDER BY c.fecha_cierre DESC, c.id DESC
    `);
    res.json(result.rows);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ error: 'Error al obtener candidatos archivados' });
  }
});

// PATCH /api/candidatos/:id/descartar - Marca como descartado sin eliminar su historial
app.patch('/api/candidatos/:id/descartar', authenticateToken, authorizeRoles(...recruiterRoles), async (req, res) => {
  const { id } = req.params;
  try {
    const result = await pool.query(`
      UPDATE Candidato c
      SET estado = 'Descartado', fecha_cierre = CURRENT_DATE
      WHERE c.id = $1
        AND c.estado = 'En consideración'
        AND NOT EXISTS (
          SELECT 1 FROM Solicitud s WHERE s.Candidato_id = c.id
        )
      RETURNING c.id, c.estado, c.nombre_completo, c.correo,
                TO_CHAR(c.fecha_cierre, 'DD-MM-YYYY') AS fecha_cierre
    `, [id]);

    if (result.rowCount === 0) {
      return res.status(409).json({
        error: 'El candidato ya tiene una solicitud o no está en consideración.'
      });
    }

    const candidato = result.rows[0];
    const emailSent = await resendService.sendNonSelectionEmail({
      to: candidato.correo,
      candidateName: candidato.nombre_completo
    });

    res.json({
      mensaje: 'Candidato descartado exitosamente',
      emailSent,
      candidato: {
        id: candidato.id,
        estado: candidato.estado,
        fecha_cierre: candidato.fecha_cierre
      }
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ error: 'Error al descartar candidato' });
  }
});

// GET /api/solicitudes/pendientes - Lista solicitudes que no tienen evaluador
app.get('/api/solicitudes/pendientes', authenticateToken, authorizeRoles(...recruiterRoles), async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT s.id, c.nombre_completo AS candidato_nombre, cg.nombre AS cargo,
             TO_CHAR(s.fecha_creacion, 'DD-MM-YYYY') as fecha_creacion
      FROM Solicitud s
      INNER JOIN Candidato c ON s.Candidato_id = c.id
      INNER JOIN Cargo cg ON c.Cargo_id = cg.id
      WHERE s.Usuario_Responsable_id IS NULL AND s.estado = 'Pendiente'
      ORDER BY s.id ASC
    `);
    res.json(result.rows);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ error: 'Error al cargar solicitudes pendientes' });
  }
});

// GET /api/usuarios/evaluadores - Trae dinámicamente usuarios con Rol 'Profesional Evaluador'
app.get('/api/usuarios/evaluadores', authenticateToken, authorizeRoles(...recruiterRoles), async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT u.id, u.nombre_completo 
      FROM Usuario u 
      INNER JOIN Rol r ON u.Rol_id = r.id 
      WHERE r.nombre = 'Profesional Evaluador'
    `);
    res.json(result.rows);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ error: 'Error al cargar evaluadores' });
  }
});

// PUT /api/solicitudes/asignar - Asigna el evaluador a la solicitud
app.put('/api/solicitudes/asignar', authenticateToken, authorizeRoles(...recruiterRoles), async (req, res) => {
  const { solicitud_id, evaluador_id, fecha, hora } = req.body;
  const solicitudId = Number(solicitud_id);
  const evaluadorId = Number(evaluador_id);
  const schedule = getEvaluationSchedule(fecha, hora);

  if (!Number.isInteger(solicitudId) || solicitudId < 1) {
    return res.status(400).json({ error: 'La solicitud indicada no es válida.' });
  }
  if (!Number.isInteger(evaluadorId) || evaluadorId < 1) {
    return res.status(400).json({ error: 'El evaluador seleccionado no es válido.' });
  }
  if (!schedule) {
    return res.status(400).json({ error: 'Seleccione una fecha y hora válidas para la evaluación.' });
  }

  let client;
  let transactionOpen = false;
  let calendarEvent;
  let interviewDetails;

  try {
    client = await pool.connect();
    await client.query('BEGIN');
    transactionOpen = true;

    const result = await client.query(`
      SELECT s.id, c.nombre_completo AS candidato_nombre, c.correo AS candidato_correo,
             c.telefono AS candidato_telefono, cg.nombre AS cargo,
             u.nombre_completo AS evaluador_nombre, u.correo AS evaluador_correo
      FROM Solicitud s
      INNER JOIN Candidato c ON c.id = s.Candidato_id
      INNER JOIN Cargo cg ON cg.id = c.Cargo_id
      INNER JOIN Usuario u ON u.id = $2
      INNER JOIN Rol r ON r.id = u.Rol_id
      WHERE s.id = $1
        AND s.Usuario_Responsable_id IS NULL
        AND s.estado = 'Pendiente'
        AND r.nombre = 'Profesional Evaluador'
      FOR UPDATE OF s
    `, [solicitudId, evaluadorId]);

    if (result.rowCount === 0) {
      await client.query('ROLLBACK');
      transactionOpen = false;
      return res.status(409).json({
        error: 'La solicitud ya no está pendiente o el usuario no es un evaluador válido.'
      });
    }

    interviewDetails = result.rows[0];
    const description = [
      `Postulante: ${interviewDetails.candidato_nombre}`,
      `Correo del postulante: ${interviewDetails.candidato_correo}`,
      `Teléfono del postulante: ${interviewDetails.candidato_telefono || 'No informado'}`,
      `Cargo: ${interviewDetails.cargo}`,
      `Evaluador: ${interviewDetails.evaluador_nombre}`,
      `Correo del evaluador: ${interviewDetails.evaluador_correo}`,
      `Fecha: ${schedule.fechaTexto}`,
      `Hora: ${hora} (America/Santiago)`,
      `Duración: ${evaluationDurationMinutes} minutos`
    ].join('\n');

    calendarEvent = await calendarService.crearEntrevista({
      titulo: `${interviewDetails.evaluador_nombre} - ${interviewDetails.candidato_nombre}`,
      descripcion: description,
      fechaInicio: schedule.fechaInicio,
      fechaFin: schedule.fechaFin
    });

    const assignment = await client.query(
      `UPDATE Solicitud
       SET Usuario_Responsable_id = $1, estado = 'En proceso'
       WHERE id = $2 AND Usuario_Responsable_id IS NULL AND estado = 'Pendiente'`,
      [evaluadorId, solicitudId]
    );

    if (assignment.rowCount === 0) {
      throw new Error('La solicitud dejó de estar pendiente durante la asignación.');
    }

    await client.query('COMMIT');
    transactionOpen = false;
  } catch (err) {
    if (transactionOpen && client) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        console.error('Error al revertir la asignación:', rollbackError.message);
      }
    }

    if (calendarEvent && calendarEvent.id) {
      try {
        await calendarService.eliminarEntrevista(calendarEvent.id);
      } catch (cleanupError) {
        console.error('No se pudo eliminar el evento de Calendar tras fallar la asignación:', cleanupError.message);
      }
    }

    console.error('Error al asignar la evaluación y crear el evento:', err.message);
    return res.status(500).json({
      error: 'No se pudo asignar la evaluación ni crear el evento en Calendar.'
    });
  } finally {
    if (client) client.release();
  }

  const emailSent = await resendService.sendInterviewEmail({
    to: interviewDetails.candidato_correo,
    candidateName: interviewDetails.candidato_nombre,
    evaluatorName: interviewDetails.evaluador_nombre,
    cargo: interviewDetails.cargo,
    fecha: schedule.fechaTexto,
    hora
  });

  res.json({
    mensaje: 'Evaluador asignado y evento de Calendar creado correctamente.',
    emailSent
  });
});

// GET /api/evaluaciones/asignadas - Trae las solicitudes del evaluador o todas para el administrador
app.get('/api/evaluaciones/asignadas', authenticateToken, authorizeRoles(...evaluationRoles), async (req, res) => {
  const isAdministrator = req.auth.rol === 'Administrador académico';
  try {
    const result = await pool.query(`
      SELECT s.id, c.nombre_completo AS candidato_nombre, cg.nombre AS cargo,
             c.preguntas_ia, c.etiquetas_ia,
             TO_CHAR(s.fecha_creacion, 'DD-MM-YYYY') as fecha_asignacion
      FROM Solicitud s
      INNER JOIN Candidato c ON s.Candidato_id = c.id
      INNER JOIN Cargo cg ON c.Cargo_id = cg.id
      INNER JOIN Usuario u ON s.Usuario_Responsable_id = u.id
      WHERE s.estado = 'En proceso'
        AND ($1::boolean OR u.id = $2)
      ORDER BY s.id ASC
    `, [isAdministrator, req.auth.userId]);
    res.json(result.rows);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ error: 'Error al cargar evaluaciones' });
  }
});

// POST /api/evaluaciones - Guarda el resultado y finaliza la solicitud
app.post('/api/evaluaciones', authenticateToken, authorizeRoles(...evaluationRoles), async (req, res) => {
  const { solicitud_id, resultado, observaciones } = req.body;
  const solicitudId = Number(solicitud_id);

  if (!Number.isInteger(solicitudId) || solicitudId < 1) {
    return res.status(400).json({ error: 'La solicitud indicada no es válida.' });
  }
  if (!['Aprobado', 'Rechazado'].includes(resultado)) {
    return res.status(400).json({ error: 'El resultado debe ser Aprobado o Rechazado.' });
  }
  if (observaciones !== undefined && typeof observaciones !== 'string') {
    return res.status(400).json({ error: 'Las observaciones deben ser texto.' });
  }

  let client;
  let candidateToNotify;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const solicitud = await client.query(
      `SELECT s.id, s.Candidato_id, c.nombre_completo, c.correo, cg.nombre AS cargo
       FROM Solicitud s
       INNER JOIN Candidato c ON c.id = s.Candidato_id
       INNER JOIN Cargo cg ON c.Cargo_id = cg.id
       WHERE s.id = $1
         AND s.estado = 'En proceso'
         AND ($2::boolean OR s.Usuario_Responsable_id = $3)
       FOR UPDATE OF s`,
      [solicitudId, req.auth.rol === 'Administrador académico', req.auth.userId]
    );

    if (solicitud.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'La solicitud no existe o ya fue finalizada.' });
    }

    candidateToNotify = solicitud.rows[0];

    await client.query(
      `INSERT INTO Evaluacion (fecha_evaluacion, resultado_general, observaciones, Solicitud_id)
       VALUES (CURRENT_DATE, $1, $2, $3)`,
      [resultado, observaciones || '', solicitudId]
    );

    await client.query(
      `UPDATE Solicitud SET estado = 'Finalizada' WHERE id = $1`,
      [solicitudId]
    );

    await client.query(
      `UPDATE Candidato
       SET estado = CASE WHEN $1 = 'Rechazado' THEN 'Reprobado' ELSE 'Aprobado' END,
           fecha_cierre = CASE WHEN $1 = 'Rechazado' THEN CURRENT_DATE ELSE NULL END
       WHERE id = $2`,
      [resultado, solicitud.rows[0].candidato_id]
    );

    await client.query('COMMIT');
  } catch (err) {
    if (client) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        console.error('Error al revertir la evaluación:', rollbackError.message);
      }
    }
    console.error(err.message);
    return res.status(500).json({ error: 'Error al guardar la evaluación' });
  } finally {
    if (client) client.release();
  }

  let emailSent = false;
  try {
    emailSent = resultado === 'Rechazado'
      ? await resendService.sendNonSelectionEmail({
        to: candidateToNotify.correo,
        candidateName: candidateToNotify.nombre_completo
      })
      : await resendService.sendSelectionEmail({
        to: candidateToNotify.correo,
        candidateName: candidateToNotify.nombre_completo,
        cargo: candidateToNotify.cargo
      });
  } catch (emailError) {
    console.error('La evaluación se guardó, pero no se pudo enviar el correo:', emailError.message);
  }

  return res.json({
    mensaje: 'Evaluación registrada con éxito',
    emailSent
  });
});

// GET /api/sidebar-metrics - Métricas dinámicas para el Sidebar
app.get('/api/sidebar-metrics', authenticateToken, async (req, res) => {
  try {
    const candidatos = await pool.query("SELECT COUNT(*) FROM Candidato WHERE estado = 'En consideración'");
    const solicitudesActivas = await pool.query("SELECT COUNT(*) FROM Solicitud WHERE estado = 'Pendiente'");
    const evaluacionesPendientes = await pool.query("SELECT COUNT(*) FROM Solicitud WHERE estado = 'En proceso'");

    const ingresos = await pool.query(`
      SELECT COUNT(*) FROM Evaluacion 
      WHERE resultado_general = 'Aprobado' 
      AND EXTRACT(MONTH FROM fecha_evaluacion) = EXTRACT(MONTH FROM CURRENT_DATE)
      AND EXTRACT(YEAR FROM fecha_evaluacion) = EXTRACT(YEAR FROM CURRENT_DATE)
    `);

    const totalEvaluaciones = await pool.query('SELECT COUNT(*) FROM Evaluacion');
    const totalAprobados = await pool.query("SELECT COUNT(*) FROM Evaluacion WHERE resultado_general = 'Aprobado'");
    
    let efectividadCalc = 0;
    const countTotal = parseInt(totalEvaluaciones.rows[0].count);
    const countAprobados = parseInt(totalAprobados.rows[0].count);
    
    if (countTotal > 0) {
      efectividadCalc = Math.round((countAprobados / countTotal) * 100);
    }

    res.json({
      candidatos: parseInt(candidatos.rows[0].count),
      solicitudesActivas: parseInt(solicitudesActivas.rows[0].count),
      evaluacionesPendientes: parseInt(evaluacionesPendientes.rows[0].count),
      efectividad: efectividadCalc,
      ingresosMes: parseInt(ingresos.rows[0].count)
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ error: 'Error al obtener métricas dinámicas' });
  }
});

// GET /api/dashboard-kpis - Conteo exacto y Porcentajes
app.get('/api/dashboard-kpis', authenticateToken, async (req, res) => {
  try {
    const candidatosRes = await pool.query('SELECT COUNT(*) FROM Candidato');
    const solTotalesRes = await pool.query('SELECT COUNT(*) FROM Solicitud');
    const solPendientesRes = await pool.query("SELECT COUNT(*) FROM Solicitud WHERE estado = 'Pendiente'");
    const solEnProcesoRes = await pool.query("SELECT COUNT(*) FROM Solicitud WHERE estado = 'En proceso'");
    
    const evalTotalesRes = await pool.query('SELECT COUNT(*) FROM Evaluacion');
    const evalAprobadosRes = await pool.query("SELECT COUNT(*) FROM Evaluacion WHERE resultado_general = 'Aprobado'");

    const totales = parseInt(candidatosRes.rows[0].count);
    const abiertas = parseInt(solPendientesRes.rows[0].count);
    const pendientes = parseInt(solEnProcesoRes.rows[0].count);
    const aprobados = parseInt(evalAprobadosRes.rows[0].count);

    const totalSol = parseInt(solTotalesRes.rows[0].count);
    const totalEval = parseInt(evalTotalesRes.rows[0].count);

    const porcentajeAprobados = totalEval > 0 ? Math.round((aprobados / totalEval) * 100) : 0;
    const porcentajeEsperando = totalSol > 0 ? Math.round((abiertas / totalSol) * 100) : 0;
    const porcentajeEnProceso = totalSol > 0 ? Math.round((pendientes / totalSol) * 100) : 0;

    res.json({
      totales, abiertas, pendientes, aprobados,
      porcentajeAprobados, porcentajeEsperando, porcentajeEnProceso
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ error: 'Error al obtener KPIs del dashboard' });
  }
});

// Endpoint para iniciar sesión
app.post('/api/login', async (req, res) => {
  const { correo, password } = req.body;
  try {
    const result = await pool.query(
      `SELECT u.id, u.nombre_completo, u.correo, u.password, r.nombre AS rol
       FROM Usuario u 
       INNER JOIN Rol r ON u.Rol_id = r.id 
       WHERE u.correo = $1`,
      [correo]
    );

    const user = result.rows[0];
    if (!user || !(await verifyPassword(password, user.password))) {
      return res.status(401).json({ error: 'Correo o contraseña incorrectos' });
    }

    if (!isPasswordHash(user.password)) {
      const passwordHash = await hashPassword(password);
      await pool.query(
        'UPDATE Usuario SET password = $1 WHERE id = $2 AND password = $3',
        [passwordHash, user.id, user.password]
      );
    }

    const token = createAccessToken(user);
    res.json({
      token,
      usuario: {
        id: user.id,
        nombre_completo: user.nombre_completo,
        correo: user.correo,
        rol: user.rol
      }
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ error: 'Error del servidor al intentar iniciar sesión' });
  }
});
// ==========================================
// MÓDULO DE ADMINISTRACIÓN DE USUARIOS
// ==========================================

// GET /api/roles - Obtener lista de roles para el select del formulario
app.get('/api/roles', authenticateToken, authorizeRoles('Administrador académico'), async (req, res) => {
  try {
    const result = await pool.query('SELECT id, nombre FROM Rol ORDER BY id ASC');
    res.json(result.rows);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ error: 'Error al obtener roles' });
  }
});

// GET /api/usuarios - Obtener la lista de usuarios registrados
app.get('/api/usuarios', authenticateToken, authorizeRoles('Administrador académico'), async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT u.id, u.nombre_completo, u.correo, r.nombre AS rol 
      FROM Usuario u 
      INNER JOIN Rol r ON u.Rol_id = r.id 
      ORDER BY u.id DESC
    `);
    res.json(result.rows);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ error: 'Error al obtener usuarios' });
  }
});

// POST /api/usuarios - Crear un nuevo usuario
app.post('/api/usuarios', authenticateToken, authorizeRoles('Administrador académico'), async (req, res) => {
  const { nombre_completo, correo, password, rol_id } = req.body;
  if (typeof password !== 'string' || password.length < 8) {
    return res.status(400).json({ error: 'La contraseña debe tener al menos 8 caracteres.' });
  }
  try {
    // Verificar si el correo ya está en uso
    const userExists = await pool.query('SELECT id FROM Usuario WHERE correo = $1', [correo]);
    if (userExists.rows.length > 0) {
      return res.status(400).json({ error: 'El correo ya está registrado en el sistema' });
    }

    const passwordHash = await hashPassword(password);
    const newUser = await pool.query(
      'INSERT INTO Usuario (nombre_completo, correo, password, Rol_id) VALUES ($1, $2, $3, $4) RETURNING id, nombre_completo',
      [nombre_completo, correo, passwordHash, rol_id]
    );
    res.status(201).json({ mensaje: 'Usuario creado con éxito', usuario: newUser.rows[0] });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ error: 'Error interno al crear usuario' });
  }
});

if (require.main === module) {
  app.listen(3001, () => {
    console.log('Servidor backend corriendo en puerto 3001');
  });
}

module.exports = app;