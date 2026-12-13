import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Menu, Search } from "lucide-react";
import { SIDEBAR_COLLAPSE_TOGGLED_EVENT } from "../utils/sidebarMetricsEvents";
import "../styles.css";

export default function Topbar() {
  const [usuario, setUsuario] = useState({ nombre: "Usuario", rol: "Rol" });
  const [busqueda, setBusqueda] = useState("");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => localStorage.getItem("sidebar_collapsed") === "true"
  );
  const navigate = useNavigate();

  useEffect(() => {
    // Cargar usuario logueado correctamente
    const auth = JSON.parse(localStorage.getItem("usuario_autenticado") || "{}");
    // Soporte para los dos nombres que hemos manejado (nombre y nombre_completo)
    const nombreStr = auth.nombre || auth.nombre_completo; 
    if (nombreStr) {
      setUsuario({
        nombre: `${nombreStr} ${auth.apellido || ""}`.trim(),
        rol: auth.rol || "Rol"
      });
    }
  }, []);

  // Función que se ejecuta al presionar una tecla en el buscador
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      if (busqueda.trim() !== "") {
        // Redirige a la página de candidatos enviando la palabra por la URL
        navigate(`/candidatos?q=${encodeURIComponent(busqueda)}`);
      } else {
        // Si busca vacío, lo lleva a la vista general
        navigate(`/candidatos`);
      }
    }
  };

  const toggleSidebar = () => {
    const nextCollapsed = !sidebarCollapsed;
    localStorage.setItem("sidebar_collapsed", String(nextCollapsed));
    setSidebarCollapsed(nextCollapsed);
    window.dispatchEvent(new Event(SIDEBAR_COLLAPSE_TOGGLED_EVENT));
  };

  return (
    <header className="dash-topbar">
      <div className="dash-topbar-left">
        <button
          type="button"
          className="dash-topbar-menu"
          onClick={toggleSidebar}
          aria-label={sidebarCollapsed ? "Expandir menú" : "Contraer menú"}
          aria-expanded={!sidebarCollapsed}
          aria-controls="dash-navigation"
          title={sidebarCollapsed ? "Expandir menú" : "Contraer menú"}
        >
          <Menu size={20} aria-hidden="true" />
        </button>
        <img className="dash-topbar-logo" src="/images/aquachile.png" alt="AquaChile" />
        <span className="dash-topbar-brand-tagline">
          TALENTOS · RECLUTAMIENTO &amp; SELECCIÓN
        </span>
      </div>
      <div className="dash-topbar-search">
        <div className="dash-topbar-search-control">
          <Search size={16} aria-hidden="true" />
          <input
            type="text"
            placeholder="Buscar por candidato o cargo... (Presiona Enter)"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            onKeyDown={handleKeyDown}
          />
        </div>
      </div>
      <div className="dash-topbar-user">
        <select className="dash-select-faena" aria-label="Faena activa">
          <option>Faena Activa: Todas</option>
        </select>
        <div className="dash-user-info">
          <strong>{usuario.nombre}</strong>
          <span>{usuario.rol}</span>
        </div>
      </div>
    </header>
  );
}