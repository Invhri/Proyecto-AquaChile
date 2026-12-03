import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import EvaluacionesPage from "./EvaluacionesPage";

describe("EvaluacionesPage", () => {
  it("muestra el estado vacío de evaluaciones", () => {
    render(
      <MemoryRouter>
        <EvaluacionesPage />
      </MemoryRouter>
    );

    expect(screen.getByRole("heading", { name: "Evaluaciones Pendientes" })).not.toBeNull();
    expect(screen.getByText("No tienes evaluaciones pendientes en este momento.")).not.toBeNull();
  });

  it("abre la ficha al seleccionar una evaluación asignada", async () => {
    localStorage.setItem(
      "usuario_autenticado",
      JSON.stringify({ correo: "evaluador@aquachile.cl" })
    );
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((url: string) =>
        Promise.resolve({
          ok: true,
          json: async () =>
            url.includes("/api/evaluaciones/asignadas")
              ? [{ id: 1, candidato_nombre: "Ana Pérez", cargo: "Analista", fecha_asignacion: "2026-11-03" }]
              : {}
        })
      )
    );

    render(
      <MemoryRouter>
        <EvaluacionesPage />
      </MemoryRouter>
    );

    fireEvent.click(await screen.findByRole("button", { name: "Evaluar" }));

    const ficha = screen.getByRole("complementary", { name: "Ficha de evaluación" });
    expect(ficha).not.toBeNull();
    expect(screen.getByRole("heading", { name: "Ficha de evaluación" })).not.toBeNull();
    expect(within(ficha).getByText("Ana Pérez")).not.toBeNull();
  });

  it("finaliza una evaluación rechazada aunque falle el correo de notificación", async () => {
    localStorage.setItem(
      "usuario_autenticado",
      JSON.stringify({ correo: "evaluador@aquachile.cl" })
    );
    const fetchMock = vi.fn((url: string) => Promise.resolve({
      ok: true,
      json: async () => url.includes("/api/evaluaciones/asignadas")
        ? [{ id: 1, candidato_nombre: "Ana Pérez", cargo: "Analista", fecha_asignacion: "03-12-2026" }]
        : { emailSent: false }
    }));
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const alertSpy = vi.spyOn(window, "alert").mockImplementation(() => {});

    render(
      <MemoryRouter>
        <EvaluacionesPage />
      </MemoryRouter>
    );

    fireEvent.click(await screen.findByRole("button", { name: "Evaluar" }));
    fireEvent.change(screen.getByLabelText("Dictamen final"), { target: { value: "Rechazado" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar y finalizar" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "http://localhost:3001/api/evaluaciones",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({
            solicitud_id: 1,
            resultado: "Rechazado",
            observaciones: ""
          })
        })
      );
    });
    expect(await screen.findByText("No tienes evaluaciones pendientes en este momento.")).not.toBeNull();
    expect(alertSpy).toHaveBeenCalledWith(expect.stringContaining("no se pudo enviar el correo"));
  });
});
