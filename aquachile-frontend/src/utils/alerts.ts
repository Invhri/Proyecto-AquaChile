import Swal from "sweetalert2";
import "sweetalert2/dist/sweetalert2.min.css";

export type AlertType = "success" | "error" | "warning";

const alertTitles: Record<AlertType, string> = {
  success: "Operación exitosa",
  error: "Ocurrió un error",
  warning: "Atención"
};

export function showAlert(type: AlertType, message: string) {
  return Swal.fire({
    icon: type,
    title: alertTitles[type],
    text: message,
    confirmButtonText: "Aceptar",
    confirmButtonColor: "#f97316"
  });
}

export async function confirmAction(message: string) {
  const result = await Swal.fire({
    icon: "warning",
    title: "Confirma la acción",
    text: message,
    showCancelButton: true,
    confirmButtonText: "Sí, continuar",
    cancelButtonText: "Cancelar",
    confirmButtonColor: "#f97316",
    cancelButtonColor: "#6b7280",
    reverseButtons: true
  });

  return result.isConfirmed;
}
