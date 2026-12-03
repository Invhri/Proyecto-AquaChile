import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import SolicitudesEvaluacionPage from "./SolicitudesEvaluacionPage";

describe("SolicitudesEvaluacionPage", () => {
  it("muestra el estado vacío de solicitudes", () => {
    render(
      <MemoryRouter>
        <SolicitudesEvaluacionPage />
      </MemoryRouter>
    );

    expect(screen.getByRole("heading", { name: "Solicitudes Pendientes de Asignación" })).not.toBeNull();
    expect(screen.getByText("No hay solicitudes pendientes de asignación.")).not.toBeNull();
  });

  it("asigna evaluador y horario aunque Resend no pueda enviar el correo", async () => {
    const fetchMock = vi.fn((url: string, options?: RequestInit) => {
      if (url.endsWith("/pendientes")) {
        return Promise.resolve({
          ok: true,
          json: async () => [{ id: 8, candidato_nombre: "Ana Pérez", cargo: "Analista", fecha_creacion: "02-12-2026" }]
        });
      }
      if (url.endsWith("/evaluadores")) {
        return Promise.resolve({
          ok: true,
          json: async () => [{ id: 3, nombre_completo: "Eva Soto" }]
        });
      }
      return Promise.resolve({
        ok: true,
        json: async () => ({ emailSent: false })
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    const alertSpy = vi.spyOn(window, "alert").mockImplementation(() => {});

    render(
      <MemoryRouter>
        <SolicitudesEvaluacionPage />
      </MemoryRouter>
    );

    fireEvent.change(await screen.findByLabelText("Evaluador para Ana Pérez"), { target: { value: "3" } });
    fireEvent.change(screen.getByLabelText("Fecha para Ana Pérez"), { target: { value: "2026-12-10" } });
    fireEvent.change(screen.getByLabelText("Hora para Ana Pérez"), { target: { value: "10:30" } });
    fireEvent.click(screen.getByRole("button", { name: "Asignar" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "http://localhost:3001/api/solicitudes/asignar",
        expect.objectContaining({
          method: "PUT",
          body: JSON.stringify({
            solicitud_id: 8,
            evaluador_id: 3,
            fecha: "2026-12-10",
            hora: "10:30"
          })
        })
      );
    });
    expect(await screen.findByText("No hay solicitudes pendientes de asignación.")).not.toBeNull();
    expect(alertSpy).toHaveBeenCalledWith(expect.stringContaining("no se pudo enviar el correo"));
  });
});
