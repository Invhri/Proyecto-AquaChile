import React, { useState, useEffect } from "react";
import Sidebar from "../components/Sidebar";
import Topbar from "../components/Topbar";
import { notifySidebarMetricsChanged } from "../utils/sidebarMetricsEvents";
import { apiFetch } from "../utils/api";
import { showAlert } from "../utils/alerts";
import "../styles.css";

type AssignmentSelection = {
  evaluadorId: number | null;
  fecha: string;
  hora: string;
};

export default function SolicitudesEvaluacionPage() {
  const [solicitudes, setSolicitudes] = useState<any[]>([]);
  const [evaluadores, setEvaluadores] = useState<any[]>([]);
  const [seleccionados, setSeleccionados] = useState<Record<number, AssignmentSelection>>({});

  useEffect(() => {
    const fetchSolicitudes = async () => {
      try {
        const res = await apiFetch('http://localhost:3001/api/solicitudes/pendientes');
        if (res.ok) setSolicitudes(await res.json());
      } catch (err) { console.error("Error al cargar solicitudes:", err); }
    };
    const fetchEvaluadores = async () => {
      try {
        const res = await apiFetch('http://localhost:3001/api/usuarios/evaluadores');
        if (res.ok) setEvaluadores(await res.json());
      } catch (err) { console.error("Error al cargar evaluadores:", err); }
    };
    fetchSolicitudes();
    fetchEvaluadores();
  }, []);

  const handleSelectChange = (solicitudId: number, evaluadorId: string) => {
    setSeleccionados((current) => ({
      ...current,
      [solicitudId]: {
        evaluadorId: evaluadorId ? Number(evaluadorId) : null,
        fecha: current[solicitudId]?.fecha || "",
        hora: current[solicitudId]?.hora || ""
      }
    }));
  };

  const handleScheduleChange = (
    solicitudId: number,
    field: "fecha" | "hora",
    value: string
  ) => {
    setSeleccionados((current) => ({
      ...current,
      [solicitudId]: {
        evaluadorId: current[solicitudId]?.evaluadorId || null,
        fecha: field === "fecha" ? value : current[solicitudId]?.fecha || "",
        hora: field === "hora" ? value : current[solicitudId]?.hora || ""
      }
    }));
  };

  const handleAsignar = async (solicitudId: number) => {
    const seleccion = seleccionados[solicitudId];
    if (!seleccion?.evaluadorId || !seleccion.fecha || !seleccion.hora) {
      await showAlert("warning", "Seleccione un evaluador, una fecha y una hora antes de asignar.");
      return;
    }

    try {
      const res = await apiFetch('http://localhost:3001/api/solicitudes/asignar', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          solicitud_id: solicitudId,
          evaluador_id: seleccion.evaluadorId,
          fecha: seleccion.fecha,
          hora: seleccion.hora
        })
      });
      const responseData = await res.json();
      if (res.ok) {
        notifySidebarMetricsChanged();
        await showAlert(
          responseData.emailSent === false ? "warning" : "success",
          responseData.emailSent === false
            ? "Evaluación asignada y evento creado; no se pudo enviar el correo al postulante."
            : "Evaluación asignada, evento creado y detalles enviados al postulante."
        );
        setSolicitudes((current) => current.filter((solicitud) => solicitud.id !== solicitudId));
      } else {
        await showAlert("error", responseData.error || "Error al asignar el evaluador.");
      }
    } catch (err) {
      console.error(err);
      await showAlert("error", "Error de conexión al asignar evaluador.");
    }
  };

  return (
    <div className="dash-layout">
      <Sidebar />
      <div className="dash-main-wrapper">
        <Topbar />

        <main className="dash-workspace">
          <section className="dash-center-column">
            <div className="dash-breadcrumb">
              Reclutamiento & Selección / Procesos Vigentes / <strong>Asignación de Evaluaciones</strong>
            </div>
            <h1 className="dash-page-title">Solicitudes Pendientes de Asignación</h1>
            <p style={{ color: '#666', marginBottom: '20px' }}>
              Seleccione evaluador, fecha y hora para cada evaluación. La duración es de 60 minutos en horario de Chile.
            </p>

            <div style={{ background: '#fff', padding: '20px', borderRadius: '8px', border: '1px solid #ddd' }}>
              {solicitudes.length > 0 ? (
                solicitudes.map((sol) => (
                  <div key={sol.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px', padding: '15px 0', borderBottom: '1px solid #eee' }}>
                    <div>
                      <strong style={{ display: 'block', color: '#445563', fontSize: '16px' }}>{sol.candidato_nombre}</strong>
                      <span style={{ fontSize: '14px', color: '#888' }}>Cargo: {sol.cargo} | Solicitado: {sol.fecha_creacion}</span>
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'flex-end' }}>
                      <label style={{ display: 'grid', gap: '4px', color: '#445563', fontSize: '13px' }}>
                        Evaluador
                        <select
                          className="formulario-input"
                          style={{ margin: 0, width: '220px' }}
                          aria-label={`Evaluador para ${sol.candidato_nombre}`}
                          value={seleccionados[sol.id]?.evaluadorId || ""}
                          onChange={(e) => handleSelectChange(sol.id, e.target.value)}
                        >
                          <option value="">-- Seleccionar --</option>
                          {evaluadores.map(ev => (
                            <option key={ev.id} value={ev.id}>{ev.nombre_completo}</option>
                          ))}
                        </select>
                      </label>
                      <label style={{ display: 'grid', gap: '4px', color: '#445563', fontSize: '13px' }}>
                        Fecha
                        <input
                          type="date"
                          className="formulario-input"
                          style={{ margin: 0, width: '160px' }}
                          aria-label={`Fecha para ${sol.candidato_nombre}`}
                          value={seleccionados[sol.id]?.fecha || ""}
                          onChange={(e) => handleScheduleChange(sol.id, "fecha", e.target.value)}
                        />
                      </label>
                      <label style={{ display: 'grid', gap: '4px', color: '#445563', fontSize: '13px' }}>
                        Hora
                        <input
                          type="time"
                          className="formulario-input"
                          style={{ margin: 0, width: '130px' }}
                          aria-label={`Hora para ${sol.candidato_nombre}`}
                          value={seleccionados[sol.id]?.hora || ""}
                          onChange={(e) => handleScheduleChange(sol.id, "hora", e.target.value)}
                        />
                      </label>
                      <button className="dash-btn-primary" onClick={() => handleAsignar(sol.id)}>Asignar</button>
                    </div>
                  </div>
                ))
              ) : (
                <p style={{ textAlign: 'center', color: '#888' }}>No hay solicitudes pendientes de asignación.</p>
              )}
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}