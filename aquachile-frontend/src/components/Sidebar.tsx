import React, { useState, useEffect } from "react";
import { NavLink } from "react-router-dom";
import {
  BriefcaseBusiness,
  CalendarDays,
  ClipboardList,
  LayoutDashboard,
  LogOut,
  Settings,
  Users
} from "lucide-react";
import {
  SIDEBAR_COLLAPSE_TOGGLED_EVENT,
  SIDEBAR_METRICS_CHANGED_EVENT
} from "../utils/sidebarMetricsEvents";
import { apiFetch } from "../utils/api";

export default function Sidebar() {
  const [collapsed, setCollapsed] = useState(
    () => localStorage.getItem("sidebar_collapsed") === "true"
  );
  const [metricas, setMetricas] = useState({
    candidatos: 0,
    solicitudesActivas: 0,
    evaluacionesPendientes: 0,
    efectividad: 0,
    ingresosMes: 0
  });

  // Leemos el usuario autenticado guardado en el Login
  const usuarioAuth = JSON.parse(localStorage.getItem("usuario_autenticado") || "{}");
  const rolUsuario = usuarioAuth.rol || "";

  useEffect(() => {
    const syncCollapsedState = () => {
      setCollapsed(localStorage.getItem("sidebar_collapsed") === "true");
    };
    let isMounted = true;
    const fetchMetricas = async () => {
      try {
        const res = await apiFetch('http://localhost:3001/api/sidebar-metrics');
        if (res.ok) {
          const data = await res.json();
          if (isMounted) setMetricas(data);
        }
      } catch (err) {
        console.error("Error al cargar métricas del sidebar:", err);
      }
    };

    window.addEventListener(SIDEBAR_METRICS_CHANGED_EVENT, fetchMetricas);
    window.addEventListener(SIDEBAR_COLLAPSE_TOGGLED_EVENT, syncCollapsedState);
    fetchMetricas();

    return () => {
      isMounted = false;
      window.removeEventListener(SIDEBAR_METRICS_CHANGED_EVENT, fetchMetricas);
      window.removeEventListener(SIDEBAR_COLLAPSE_TOGGLED_EVENT, syncCollapsedState);
    };
  }, []);

  // Todos los ítems posibles
  const allItems = [
    { 
      to: "/dashboard", 
      label: "Dashboard / Inicio", 
      icon: LayoutDashboard,
      badge: null, 
      badgeClass: null,
      roles: ["Administrador académico", "Analista de Reclutamiento", "Profesional Evaluador", "Jefatura o contraparte simulada"]
    },
    { 
      to: "/candidatos", 
      label: "Candidatos", 
      icon: Users,
      badge: metricas.candidatos, 
      badgeClass: "dash-badge",
      roles: ["Administrador académico", "Analista de Reclutamiento"] 
    },
    { 
      to: "/solicitudes", 
      label: "Solicitudes de Evaluación", 
      icon: BriefcaseBusiness,
      badge: `${metricas.solicitudesActivas} activas`, 
      badgeClass: "dash-badge-naranjo",
      roles: ["Administrador académico", "Analista de Reclutamiento"]
    },
    {
      to: "/calendario",
      label: "Calendario",
      icon: CalendarDays,
      badge: null,
      badgeClass: null,
      roles: ["Administrador académico", "Analista de Reclutamiento", "Profesional Evaluador", "Jefatura o contraparte simulada"]
    },
    { 
      to: "/evaluaciones", 
      label: "Evaluaciones", 
      icon: ClipboardList,
      badge: `${metricas.evaluacionesPendientes} pend.`, 
      badgeClass: "dash-badge-outline",
      roles: ["Administrador académico", "Profesional Evaluador"]
    },
    { 
      to: "/admin-usuarios", 
      label: "Gestión de Usuarios", 
      icon: Settings,
      badge: null, 
      badgeClass: null,
      roles: ["Administrador académico"] // <-- Solo visible para el admin
    }
  ];

  // Filtramos las opciones visibles según el rol del usuario actual
  const itemsVisibles = allItems.filter(item => item.roles.includes(rolUsuario));

  // Función para cerrar sesión
  const handleLogout = () => {
    sessionStorage.removeItem("access_token");
    localStorage.removeItem("access_token");
    localStorage.removeItem("usuario_autenticado");
    window.location.href = "/";
  };

  return (
    <aside className={`dash-sidebar${collapsed ? " is-collapsed" : ""}`}>
      <nav className="dash-nav" id="dash-navigation">
        {itemsVisibles.map((i) => {
          const Icon = i.icon;
          return (
            <NavLink
              key={i.to}
              title={collapsed ? i.label : undefined}
              aria-label={i.label}
              to={i.to}
              className={({ isActive }) =>
                "dash-nav-item" + (isActive ? " activo" : "")
              }
            >
              <span className="dash-icon">
                <Icon size={18} strokeWidth={1.8} aria-hidden="true" />
              </span>
              <span className="dash-nav-label">{i.label}</span>
              {i.badge !== null && (
                <span className={`dash-nav-badge ${i.badgeClass || ""}`}>{i.badge}</span>
              )}
            </NavLink>
          );
        })}

        {/* Botón de Cerrar Sesión */}
        <button 
          onClick={handleLogout} 
          className="dash-nav-item" 
          aria-label="Cerrar Sesión"
          title={collapsed ? "Cerrar Sesión" : undefined}
          style={{ background: 'none', border: 'none', width: '100%', textAlign: 'left', cursor: 'pointer', color: '#d9534f', marginTop: 'auto' }}
        >
          <span className="dash-icon">
            <LogOut size={18} strokeWidth={1.8} aria-hidden="true" />
          </span>
          <span className="dash-nav-label">Cerrar Sesión</span>
        </button>
      </nav>

      <div className="dash-sidebar-footer">
        <div className="dash-metric">
          <div className="dash-metric-header">
            <span className="dash-dot-green"></span> Efectividad Selección
            <strong>{metricas.efectividad}%</strong>
          </div>
          <div className="dash-progress-bar">
            <div 
              className="dash-progress-fill" 
              style={{ width: `${metricas.efectividad}%` }}
            ></div>
          </div>
          <p>{metricas.ingresosMes} ingresos cerrados este mes</p>
        </div>
      </div>
    </aside>
  );
}