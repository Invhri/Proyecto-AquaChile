import React, { useState, useEffect, useMemo } from "react";
import { useLocation } from "react-router-dom";
import Sidebar from "../components/Sidebar";
import Topbar from "../components/Topbar";
import { notifySidebarMetricsChanged } from "../utils/sidebarMetricsEvents";
import { apiFetch } from "../utils/api";
import { confirmAction, showAlert } from "../utils/alerts";
import "../styles.css";

function normalizeTags(tags: unknown): string[] {
  if (!Array.isArray(tags)) return [];
  return Array.from(new Set(tags
    .filter((tag: unknown): tag is string => typeof tag === "string")
    .map((tag: string) => tag.trim())
    .filter(Boolean)));
}

function getCandidateTags(candidate: any): string[] {
  return normalizeTags(candidate.etiquetas_ia);
}

function matchesCandidateFilters(candidate: any, searchTerm: string, selectedTags: string[]) {
  const searchableText = [
    candidate.nombre_completo,
    candidate.cargo_postulado,
    candidate.origen
  ].filter((value) => typeof value === "string").join(" ").toLowerCase();
  const matchesSearch = !searchTerm || searchableText.includes(searchTerm);
  const candidateTags = getCandidateTags(candidate);
  const matchesTags = selectedTags.every((tag) => candidateTags.includes(tag));
  return matchesSearch && matchesTags;
}

function CandidateTags({ tags }: { tags: unknown }) {
  const validTags = normalizeTags(tags);
  if (validTags.length === 0) return null;

  return (
    <div aria-label="Etiquetas generadas por IA" style={{ display: "flex", flexWrap: "wrap", gap: "6px", margin: "8px 0" }}>
      {validTags.map((tag) => (
        <span key={tag} style={{ padding: "4px 8px", borderRadius: "12px", background: "#eaf6f5", color: "#245e61", fontSize: "12px" }}>
          {tag}
        </span>
      ))}
    </div>
  );
}

export default function CandidatosPage() {
  const [candidatos, setCandidatos] = useState<any[]>([]);
  const [candidatosAprobados, setCandidatosAprobados] = useState<any[]>([]);
  const [candidatosArchivados, setCandidatosArchivados] = useState<any[]>([]);
  const [errorCarga, setErrorCarga] = useState("");
  const [etiquetasSeleccionadas, setEtiquetasSeleccionadas] = useState<string[]>([]);
  
  const location = useLocation();
  const queryParams = new URLSearchParams(location.search);
  const terminoBusqueda = queryParams.get("q")?.toLowerCase() || "";

  useEffect(() => {
    const fetchCandidatos = async () => {
      try {
        const [resActivos, resAprobados, resArchivados] = await Promise.all([
          apiFetch('http://localhost:3001/api/candidatos'),
          apiFetch('http://localhost:3001/api/candidatos/aprobados'),
          apiFetch('http://localhost:3001/api/candidatos/archivados')
        ]);
        if (!resActivos.ok || !resAprobados.ok || !resArchivados.ok) {
          throw new Error("No se pudieron cargar las listas de candidatos.");
        }

        const [activos, aprobados, archivados] = await Promise.all([
          resActivos.json(),
          resAprobados.json(),
          resArchivados.json()
        ]);
        setCandidatos(activos);
        setCandidatosAprobados(aprobados);
        setCandidatosArchivados(archivados);
      } catch (err) {
        console.error("Error al cargar candidatos:", err);
        setErrorCarga("No se pudieron cargar los candidatos. Intenta nuevamente más tarde.");
      }
    };
    fetchCandidatos();
  }, []);

  const etiquetasDisponibles = useMemo(() => {
    const allTags = [
      ...candidatos,
      ...candidatosAprobados,
      ...candidatosArchivados
    ].reduce<string[]>((tags, candidate) => tags.concat(getCandidateTags(candidate)), []);
    return Array.from(new Set(allTags)).sort((a, b) => a.localeCompare(b, "es"));
  }, [
    candidatos,
    candidatosAprobados,
    candidatosArchivados
  ]);

  const toggleAiTag = (tag: string) => {
    setEtiquetasSeleccionadas((current) => current.includes(tag)
      ? current.filter((selectedTag) => selectedTag !== tag)
      : [...current, tag]);
  };

  const candidatosSinSolicitud = useMemo(
    () => candidatos.filter((candidate) => !candidate.tiene_solicitud),
    [candidatos]
  );
  const candidatosEnProceso = useMemo(
    () => candidatos.filter((candidate) => candidate.tiene_solicitud),
    [candidatos]
  );
  const candidatosFiltrados = useMemo(
    () => candidatosSinSolicitud.filter((candidate) => matchesCandidateFilters(
      candidate,
      terminoBusqueda,
      etiquetasSeleccionadas
    )),
    [candidatosSinSolicitud, terminoBusqueda, etiquetasSeleccionadas]
  );
  const candidatosEnProcesoFiltrados = useMemo(
    () => candidatosEnProceso.filter((candidate) => matchesCandidateFilters(
      candidate,
      terminoBusqueda,
      etiquetasSeleccionadas
    )),
    [candidatosEnProceso, terminoBusqueda, etiquetasSeleccionadas]
  );
  const candidatosAprobadosFiltrados = useMemo(
    () => candidatosAprobados.filter((candidate) => matchesCandidateFilters(
      candidate,
      terminoBusqueda,
      etiquetasSeleccionadas
    )),
    [candidatosAprobados, terminoBusqueda, etiquetasSeleccionadas]
  );
  const candidatosArchivadosFiltrados = useMemo(
    () => candidatosArchivados.filter((candidate) => matchesCandidateFilters(
      candidate,
      terminoBusqueda,
      etiquetasSeleccionadas
    )),
    [candidatosArchivados, terminoBusqueda, etiquetasSeleccionadas]
  );

  const handleSolicitarEvaluacion = async (idCandidato: number) => {
    try {
      const res = await apiFetch('http://localhost:3001/api/solicitudes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ candidato_id: idCandidato })
      });
      if (res.ok) {
        notifySidebarMetricsChanged();
        await showAlert("success", "Solicitud generada exitosamente. El candidato pasará al área de asignación.");
        setCandidatos(candidatos.map(candidato =>
          candidato.id === idCandidato ? { ...candidato, tiene_solicitud: true } : candidato
        ));
      } else {
        const errorData = await res.json();
        await showAlert("error", errorData.error || "Error al generar la solicitud.");
      }
    } catch (err) {
      console.error(err);
      await showAlert("error", "Error de conexión al solicitar la evaluación.");
    }
  };

  const handleDescartar = async (idCandidato: number) => {
    const confirmar = await confirmAction(
      "¿Seguro que deseas descartar a este candidato? Se conservará en la lista de descartados durante un mes."
    );
    if (confirmar) {
      try {
        const res = await apiFetch(`http://localhost:3001/api/candidatos/${idCandidato}/descartar`, { method: 'PATCH' });
        if (res.ok) {
          notifySidebarMetricsChanged();
          const data = await res.json();
          await showAlert(
            data.emailSent === false ? "warning" : "success",
            data.emailSent === false
              ? "Candidato descartado, pero no se pudo enviar el correo de notificación."
              : "Candidato descartado exitosamente."
          );
          const descartado = candidatos.find(candidato => candidato.id === idCandidato);
          setCandidatos(candidatos.filter(candidato => candidato.id !== idCandidato));
          if (descartado) {
            setCandidatosArchivados([
              { ...descartado, ...data.candidato },
              ...candidatosArchivados
            ]);
          }
        } else {
          const errorData = await res.json();
          await showAlert("error", errorData.error || "Error al descartar.");
        }
      } catch (err) {
        console.error("Error:", err);
        await showAlert("error", "Error de conexión al descartar al candidato.");
      }
    }
  };

  const handleDownloadCv = async (candidato: any) => {
    try {
      const response = await apiFetch(
        `http://localhost:3001/uploads/cvs/${encodeURIComponent(candidato.ruta_cv)}`
      );
      if (!response.ok) throw new Error("No se pudo descargar el CV.");

      const downloadUrl = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = downloadUrl;
      link.download = candidato.ruta_cv;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 0);
    } catch (error) {
      console.error("Error al descargar el CV:", error);
      await showAlert("error", "No se pudo descargar el CV. Verifica tu sesión e inténtalo nuevamente.");
    }
  };

  const renderCandidate = (candidato: any) => {
    const yaSolicitado = candidato.tiene_solicitud;

    return (
      <div key={candidato.id} className="blue-divider-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '15px 0' }}>
        <div>
          <strong style={{ display: 'block', color: '#445563', fontSize: '16px' }}>{candidato.nombre_completo}</strong>
          <span style={{ fontSize: '13px', color: '#888', display: 'block', marginBottom: '8px' }}>
            {candidato.cargo_postulado} | Origen: <strong>{candidato.origen}</strong>
          </span>
          <span style={{ fontSize: '13px', color: '#666', display: 'block', marginBottom: '8px' }}>
            Correo: {candidato.correo} | Teléfono: {candidato.telefono}
          </span>
          <CandidateTags tags={candidato.etiquetas_ia} />

          <button
            type="button"
            onClick={() => handleDownloadCv(candidato)}
            className="link-descarga-cv"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', marginTop: '4px', border: 0, background: 'none', padding: 0, cursor: 'pointer' }}
          >
            <svg width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
              <polyline points="14 2 14 8 20 8"></polyline>
              <line x1="16" y1="13" x2="8" y2="13"></line>
              <line x1="16" y1="17" x2="8" y2="17"></line>
              <polyline points="10 9 9 9 8 9"></polyline>
            </svg>
            Descargar CV
          </button>
        </div>
        <div style={{ display: 'flex', gap: '10px' }}>
          <button
            className="dash-btn-outline"
            onClick={() => handleDescartar(candidato.id)}
            disabled={yaSolicitado}
            title={yaSolicitado ? "No se puede descartar porque ya tiene una solicitud de evaluación." : undefined}
            style={yaSolicitado ? {
              backgroundColor: '#d8dde2',
              borderColor: '#b9c1c9',
              color: '#596873',
              cursor: 'not-allowed'
            } : undefined}
          >
            Descartar
          </button>

          <button
            className="dash-btn-outline dash-btn-outline-accent"
            style={{ width: '200px' }}
            onClick={() => !yaSolicitado && handleSolicitarEvaluacion(candidato.id)}
            disabled={yaSolicitado}
          >
            {yaSolicitado ? '✓ Evaluación Solicitada' : '+ Solicitar Evaluación'}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="dash-layout">
      <Sidebar />
      <div className="dash-main-wrapper">
        <Topbar />
        <main className="dash-workspace">
          <section className="dash-center-column">
            <div className="dash-breadcrumb">
              Reclutamiento & Selección / Procesos Vigentes / <strong>Candidatos</strong>
            </div>
            
            <h1 className="dash-page-title">
              Directorio de Candidatos
              {terminoBusqueda && <span style={{fontSize:'16px', color:'#888', marginLeft:'10px'}}> (Buscando: "{terminoBusqueda}")</span>}
            </h1>

            {errorCarga && <p role="alert" style={{ color: '#b42318' }}>{errorCarga}</p>}

            <h2 style={{ marginTop: '20px', color: '#445563', fontSize: '18px' }}>Candidatos</h2>
            <section aria-label="Filtros por etiquetas inteligentes" style={{ marginTop: '12px', padding: '16px', background: '#fff', border: '1px solid #ddd', borderRadius: '8px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                <strong style={{ color: '#445563' }}>Filtrar por etiquetas IA</strong>
                {etiquetasSeleccionadas.length > 0 && (
                  <button type="button" className="dash-btn-outline" onClick={() => setEtiquetasSeleccionadas([])}>
                    Limpiar filtros
                  </button>
                )}
              </div>
              {etiquetasDisponibles.length > 0 ? (
                <div role="group" aria-label="Etiquetas disponibles" style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '12px' }}>
                  {etiquetasDisponibles.map((tag) => {
                    const selected = etiquetasSeleccionadas.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => toggleAiTag(tag)}
                        style={{
                          padding: '6px 10px',
                          border: `1px solid ${selected ? '#2cafa4' : '#d8cfc8'}`,
                          borderRadius: '16px',
                          background: selected ? '#eaf6f5' : '#fff',
                          color: '#245e61',
                          cursor: 'pointer'
                        }}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p style={{ margin: '10px 0 0', color: '#888', fontSize: '13px' }}>
                  Las etiquetas aparecerán cuando se analicen CV en PDF.
                </p>
              )}
            </section>
            <div role="region" aria-label="Candidatos" style={{ marginTop: '20px', background: '#fff', padding: '20px', borderRadius: '8px', border: '1px solid #ddd' }}>
              {candidatosFiltrados.length > 0 ? (
                candidatosFiltrados.map(renderCandidate)
              ) : (
                <p style={{ textAlign: 'center', color: '#888' }}>
                  {terminoBusqueda || etiquetasSeleccionadas.length > 0
                    ? "No se encontraron candidatos que coincidan con los filtros."
                    : "No hay candidatos postulados sin solicitud de evaluación."}
                </p>
              )}
            </div>

            <h2 style={{ marginTop: '28px', color: '#445563', fontSize: '18px' }}>
              Candidatos en Proceso de evaluación
            </h2>
            <div role="region" aria-label="Candidatos en Proceso de evaluación" style={{ marginTop: '20px', background: '#fff', padding: '20px', borderRadius: '8px', border: '1px solid #ddd' }}>
              {candidatosEnProcesoFiltrados.length > 0 ? (
                candidatosEnProcesoFiltrados.map(renderCandidate)
              ) : (
                <p style={{ textAlign: 'center', color: '#888' }}>
                  {terminoBusqueda || etiquetasSeleccionadas.length > 0
                    ? "No se encontraron candidatos en proceso que coincidan con los filtros."
                    : "No hay candidatos en proceso de evaluación."}
                </p>
              )}
            </div>

            <h2 style={{ marginTop: '28px', color: '#445563', fontSize: '18px' }}>
              Candidatos aprobados
            </h2>
            <div style={{ marginTop: '20px', background: '#fff', padding: '20px', borderRadius: '8px', border: '1px solid #ddd' }}>
              {candidatosAprobadosFiltrados.length > 0 ? (
                candidatosAprobadosFiltrados.map(candidato => (
                  <div key={candidato.id} className="blue-divider-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '15px 0' }}>
                    <div>
                      <strong style={{ display: 'block', color: '#445563', fontSize: '16px' }}>{candidato.nombre_completo}</strong>
                      <span style={{ fontSize: '13px', color: '#888', display: 'block' }}>
                        {candidato.cargo_postulado} | Origen: <strong>{candidato.origen}</strong>
                      </span>
                      <span style={{ fontSize: '13px', color: '#666', display: 'block' }}>
                        Correo: {candidato.correo} | Teléfono: {candidato.telefono}
                      </span>
                      <CandidateTags tags={candidato.etiquetas_ia} />
                    </div>
                  </div>
                ))
              ) : (
                <p style={{ textAlign: 'center', color: '#888' }}>
                  {terminoBusqueda
                    ? "No se encontraron candidatos aprobados con esa búsqueda."
                    : "No hay candidatos aprobados."}
                </p>
              )}
            </div>

            <h2 style={{ marginTop: '28px', color: '#445563', fontSize: '18px' }}>
              Candidatos descartados o que reprobaron la evaluación
            </h2>
            <div style={{ marginTop: '20px', background: '#fff', padding: '20px', borderRadius: '8px', border: '1px solid #ddd' }}>
              {candidatosArchivadosFiltrados.length > 0 ? (
                candidatosArchivadosFiltrados.map(candidato => (
                  <div key={candidato.id} className="blue-divider-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '15px 0' }}>
                    <div>
                      <strong style={{ display: 'block', color: '#445563', fontSize: '16px' }}>{candidato.nombre_completo}</strong>
                      <span style={{ fontSize: '13px', color: '#888', display: 'block' }}>
                        {candidato.cargo_postulado} | Origen: <strong>{candidato.origen}</strong>
                      </span>
                      <span style={{ fontSize: '13px', color: '#666', display: 'block' }}>
                        Correo: {candidato.correo} | Teléfono: {candidato.telefono}
                      </span>
                      <CandidateTags tags={candidato.etiquetas_ia} />
                      <span style={{ fontSize: '13px', color: '#888' }}>
                        {candidato.estado === 'Descartado' ? 'Descartado' : 'Reprobó la evaluación'} | Fecha: {candidato.fecha_cierre}
                      </span>
                    </div>
                  </div>
                ))
              ) : (
                <p style={{ textAlign: 'center', color: '#888' }}>
                  {terminoBusqueda
                    ? "No se encontraron candidatos archivados con esa búsqueda."
                    : "No hay candidatos descartados o reprobados durante el último mes."}
                </p>
              )}
              <p style={{ margin: '12px 0 0', textAlign: 'center', color: '#888', fontSize: '12px' }}>
                Esta lista muestra únicamente cierres del último mes.
              </p>
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}