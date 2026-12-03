import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import FormularioPublico from "./pages/FormularioPublicoPage";
import DashboardPage from "./pages/DashboardPage";
import Login from "./pages/LoginPage";
import FormularioInternoPage from "./pages/FormularioInternoPage";
import CandidatosPage from "./pages/CandidatosPage";
import SolicitudesEvaluacionPage from "./pages/SolicitudesEvaluacionPage";
import CalendarioPage from "./pages/CalendarioPage";
import EvaluacionesPage from "./pages/EvaluacionesPage";
import AdminUsuariosPage from "./pages/AdminUsuariosPage"; // <-- Importamos la nueva página
import { getAccessToken } from "./utils/api";

// Componente para proteger páginas privadas
const ProtectedRoute = ({
  children,
  roles
}: {
  children: JSX.Element;
  roles?: string[];
}) => {
  const usuarioAuth = localStorage.getItem("usuario_autenticado");
  const token = getAccessToken();
  if (!usuarioAuth || !token) {
    return <Navigate to="/login" replace />;
  }
  let user: { rol?: string };
  try {
    user = JSON.parse(usuarioAuth);
  } catch {
    return <Navigate to="/login" replace />;
  }
  if (roles && (!user.rol || !roles.includes(user.rol))) {
    return <Navigate to="/dashboard" replace />;
  }
  return children;
};

function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* Ruta por defecto: Redirige al Login cuando entran a la raíz */}
        <Route path="/" element={<Navigate to="/login" />} />

        {/* Rutas Públicas */}
        <Route path="/postular" element={<FormularioPublico />} />
        <Route path="/login" element={<Login />} />

        {/* Rutas privadas verificadas por sesión JWT y rol. */}
        <Route 
          path="/dashboard/*" 
          element={
            <ProtectedRoute>
              <DashboardPage />
            </ProtectedRoute>
          } 
        />
        <Route 
          path="/formulario-interno" 
          element={
            <ProtectedRoute roles={["Administrador académico", "Analista de Reclutamiento"]}>
              <FormularioInternoPage />
            </ProtectedRoute>
          } 
        />
        <Route 
          path="/candidatos" 
          element={
            <ProtectedRoute roles={["Administrador académico", "Analista de Reclutamiento"]}>
              <CandidatosPage />
            </ProtectedRoute>
          } 
        />
        
        {/* Rutas conectadas a la barra lateral */}
        <Route 
          path="/solicitudes" 
          element={
            <ProtectedRoute roles={["Administrador académico", "Analista de Reclutamiento"]}>
              <SolicitudesEvaluacionPage />
            </ProtectedRoute>
          } 
        />
        <Route
          path="/calendario"
          element={
            <ProtectedRoute>
              <CalendarioPage />
            </ProtectedRoute>
          }
        />
        <Route 
          path="/evaluaciones" 
          element={
            <ProtectedRoute roles={["Administrador académico", "Profesional Evaluador"]}>
              <EvaluacionesPage />
            </ProtectedRoute>
          } 
        />

        {/* Ruta de Administración (Solo para Administrador académico) */}
        <Route 
          path="/admin-usuarios" 
          element={
            <ProtectedRoute roles={["Administrador académico"]}>
              <AdminUsuariosPage />
            </ProtectedRoute>
          } 
        />
      </Routes>
    </BrowserRouter>
  );
}

export default App;