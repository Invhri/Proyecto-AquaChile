import React, { useState, useEffect } from "react";
import Sidebar from "../components/Sidebar";
import Topbar from "../components/Topbar";
import { notifySidebarMetricsChanged } from "../utils/sidebarMetricsEvents";
import { apiFetch } from "../utils/api";
import { confirmAction, showAlert } from "../utils/alerts";
import "../styles.css";

export default function EvaluacionesPage() {
  const [evaluaciones, setEvaluaciones] = useState<any[]>([]);
  const [evaluacionActiva, setEvaluacionActiva] = useState<any>(null);
  const [resultado, setResultado] = useState("");
  const [observaciones, setObservaciones] = useState("");

  useEffect(() => {
    const fetchEvaluaciones = async () => {
      try {
        const res = await apiFetch('http://localhost:3001/api/evaluaciones/asignadas');
        if (res.ok) setEvaluaciones(await res.json());
      } catch (err) { console.error("Error al cargar evaluaciones:", err); }
    };
    fetchEvaluaciones();
  }, []);

  const handleAbrirEvaluacion = (ev: any) => {
    setEvaluacionActiva(ev);
    setResultado("");
    setObservaciones("");
  };

  const handleGuardarEvaluacion = async () => {
    if (!resultado) {
      await showAlert("warning", "Debe seleccionar Aprobado o Rechazado.");
      return;
    }
    const confirmar = await confirmAction(
      `¿Está seguro de registrar a ${evaluacionActiva.candidato_nombre} como ${resultado.toUpperCase()}? Esta acción finalizará el proceso y no se puede deshacer.`
    );
    if (!confirmar) return;
    
    try {
      const res = await apiFetch('http://localhost:3001/api/evaluaciones', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ solicitud_id: evaluacionActiva.id, resultado, observaciones })
      });
      if (res.ok) {
        const responseData = await res.json();
        notifySidebarMetricsChanged();
        const esSeleccionado = resultado === "Aprobado";
        const mensaje = responseData.emailSent === false
          ? esSeleccionado
            ? "Evaluación registrada, pero no se pudo enviar el correo de selección al postulante."
            : "Evaluación registrada y solicitud finalizada, pero no se pudo enviar el correo al postulante."
          : esSeleccionado
            ? "Evaluación registrada y correo de selección enviado al postulante."
            : "Evaluación registrada exitosamente. La solicitud ha sido finalizada.";
        await showAlert(
          responseData.emailSent === false ? "warning" : "success",
          mensaje
        );
        setEvaluaciones(evaluaciones.filter(e => e.id !== evaluacionActiva.id));
        setEvaluacionActiva(null);
      } else {
        const errorData = await res.json();
        await showAlert("error", errorData.error || "Error al guardar la evaluación.");
      }
    } catch (err) {
      console.error(err);
      await showAlert("error", "Error de conexión con el servidor.");
    }
  };

  const preguntasIa: string[] = Array.isArray(evaluacionActiva?.preguntas_ia)
    ? evaluacionActiva.preguntas_ia.filter((question: unknown): question is string => typeof question === "string")
    : [];

  return (
    <div className="dash-layout">
      <Sidebar />
      <div className="dash-main-wrapper">
        <Topbar />

        <main className="dash-workspace">
          <section className="dash-center-column">
            <div className="dash-breadcrumb">
              Reclutamiento & Selección / Procesos Vigentes / <strong>Evaluaciones</strong>
            </div>
            <h1 className="dash-page-title">Evaluaciones Pendientes</h1>
            <p style={{ fontSize: '14px', color: '#666' }}>Postulantes asignados a tu bandeja para evaluación psicolaboral.</p>

            <div style={{ marginTop: '20px', background: '#fff', padding: '20px', borderRadius: '8px', border: '1px solid #ddd' }}>
              {evaluaciones.length > 0 ? (
                evaluaciones.map((ev, index) => (
                  <div key={index} className="blue-divider-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '15px 0' }}>
                    <div>
                      <strong style={{ display: 'block', color: '#445563' }}>{ev.candidato_nombre}</strong>
                      <span style={{ fontSize: '13px', color: '#888' }}>Cargo: {ev.cargo} | Asignado el: {ev.fecha_asignacion}</span>
                    </div>
                    <button className="dash-btn-outline dash-btn-outline-accent" onClick={() => handleAbrirEvaluacion(ev)}>Evaluar</button>
                  </div>
                ))
              ) : (
                <p style={{ textAlign: 'center', color: '#888' }}>No tienes evaluaciones pendientes en este momento.</p>
              )}
            </div>
          </section>

          {evaluacionActiva && (
            <aside className="dash-right-panel" aria-label="Ficha de evaluación">
              <div className="panel-header">
                <div className="panel-heading">
                  <span className="panel-badge">EVALUACIÓN PSICOLABORAL</span>
                  <h2 className="panel-title">Ficha de evaluación</h2>
                </div>
                <button
                  type="button"
                  className="btn-close"
                  aria-label="Cerrar ficha de evaluación"
                  onClick={() => setEvaluacionActiva(null)}
                >
                  ×
                </button>
              </div>

              <div className="panel-candidate-card">
                <span className="panel-field-caption">CANDIDATO</span>
                <h3 className="panel-candidato-nombre">{evaluacionActiva.candidato_nombre}</h3>
                <p className="panel-candidato-cargo">{evaluacionActiva.cargo}</p>
              </div>

              <section className="panel-seccion" aria-label="Preguntas sugeridas por IA">
                <div className="panel-section-heading">
                  <span className="panel-section-icon" aria-hidden="true">?</span>
                  <div>
                    <h3 className="panel-seccion-titulo">Preguntas sugeridas por IA</h3>
                    <p className="panel-section-description">Úsalas como guía si son pertinentes; no sustituyen tu criterio profesional.</p>
                  </div>
                </div>
                {preguntasIa.length > 0 ? (
                  <div style={{ maxHeight: "180px", overflowY: "auto", padding: "12px 16px", border: "1px solid #d8cfc8", borderRadius: "6px" }}>
                    <ol style={{ margin: 0, paddingLeft: "20px", color: "#445563" }}>
                      {preguntasIa.map((question, index) => (
                        <li key={`${index}-${question}`} style={{ marginBottom: "10px", lineHeight: 1.5 }}>
                          {question}
                        </li>
                      ))}
                    </ol>
                  </div>
                ) : (
                  <p className="panel-section-description">No hay preguntas sugeridas para este postulante.</p>
                )}
              </section>

              <section className="panel-seccion">
                <div className="panel-section-heading">
                  <span className="panel-section-icon" aria-hidden="true">✓</span>
                  <div>
                    <h3 className="panel-seccion-titulo">Resultado</h3>
                    <p className="panel-section-description">Registra el dictamen y agrega un resumen de la evaluación.</p>
                  </div>
                </div>

                <div className="panel-form-field">
                  <label htmlFor="evaluation-result">Dictamen final</label>
                  <select
                    id="evaluation-result"
                    className="panel-input"
                    value={resultado}
                    onChange={(e) => setResultado(e.target.value)}
                  >
                    <option value="">-- Seleccionar --</option>
                    <option value="Aprobado">✅ Aprobado</option>
                    <option value="Rechazado">❌ Rechazado</option>
                  </select>
                </div>

                <div className="panel-form-field">
                  <label htmlFor="evaluation-notes">Observaciones</label>
                  <textarea
                    id="evaluation-notes"
                    className="panel-input panel-textarea"
                    rows={5}
                    value={observaciones}
                    onChange={(e) => setObservaciones(e.target.value)}
                    placeholder="Escribe un resumen de los aspectos relevantes..."
                  />
                </div>
              </section>

              <div className="panel-footer-actions">
                <button type="button" className="dash-btn-outline" onClick={() => setEvaluacionActiva(null)}>Cancelar</button>
                <button type="button" className="dash-btn-primary" onClick={handleGuardarEvaluacion}>Guardar y finalizar</button>
              </div>
            </aside>
          )}
        </main>
      </div>
    </div>
  );
}