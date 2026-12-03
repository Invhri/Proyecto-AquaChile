import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import CandidatosPage from "./CandidatosPage";

describe("CandidatosPage", () => {
  it("muestra el directorio vacío cuando no hay candidatos", async () => {
    render(
      <MemoryRouter>
        <CandidatosPage />
      </MemoryRouter>
    );

    expect(screen.getByRole("heading", { name: "Directorio de Candidatos" })).not.toBeNull();
    expect(await screen.findByText("No hay candidatos postulados sin solicitud de evaluación.")).not.toBeNull();
  });

  it("separa postulantes y solicitudes en proceso y deshabilita visualmente descartar", async () => {
    const fetchMock = vi.fn((url: string, options?: RequestInit) => {
      if (url.endsWith("/api/solicitudes")) {
        return Promise.resolve({ ok: true, json: async () => ({}) });
      }
      return Promise.resolve({
        ok: true,
        json: async () => url.endsWith("/archivados") || url.endsWith("/aprobados") ? [] : [
          { id: 1, nombre_completo: "Ana Postulada", cargo_postulado: "Analista", origen: "Externo", tiene_solicitud: false },
          { id: 2, nombre_completo: "Luis En Proceso", cargo_postulado: "Técnico", origen: "Interno", tiene_solicitud: true }
        ]
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(window, "alert").mockImplementation(() => {});

    render(
      <MemoryRouter>
        <CandidatosPage />
      </MemoryRouter>
    );

    const postulados = screen.getByRole("region", { name: "Candidatos" });
    const enProceso = screen.getByRole("region", { name: "Candidatos en Proceso de evaluación" });
    expect(await within(postulados).findByText("Ana Postulada")).not.toBeNull();
    expect(within(postulados).queryByText("Luis En Proceso")).toBeNull();
    expect(await within(enProceso).findByText("Luis En Proceso")).not.toBeNull();

    const discardInProcess = within(enProceso).getByRole("button", { name: "Descartar" });
    expect(discardInProcess).toHaveProperty("disabled", true);
    expect(discardInProcess.style.backgroundColor).not.toBe("");

    fireEvent.click(within(postulados).getByRole("button", { name: "+ Solicitar Evaluación" }));
    await waitFor(() => {
      expect(within(postulados).queryByText("Ana Postulada")).toBeNull();
      expect(within(enProceso).getByText("Ana Postulada")).not.toBeNull();
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:3001/api/solicitudes",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ candidato_id: 1 })
      })
    );
  });

  it("filtra candidatos según el término de búsqueda de la URL", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => Promise.resolve({
        ok: true,
        json: async () => url.endsWith("/archivados") || url.endsWith("/aprobados") ? [] : [
          { id: 1, nombre_completo: "Ana Pérez", cargo_postulado: "Analista", origen: "Externo", ruta_cv: "ana.pdf" },
          { id: 2, nombre_completo: "Luis Soto", cargo_postulado: "Técnico", origen: "Interno", ruta_cv: "luis.pdf" }
        ]
      }))
    );

    render(
      <MemoryRouter initialEntries={["/candidatos?q=ana"]}>
        <CandidatosPage />
      </MemoryRouter>
    );

    expect(await screen.findByText("Ana Pérez")).not.toBeNull();
    expect(screen.queryByText("Luis Soto")).toBeNull();
  });

  it("filtra candidatos por las etiquetas generadas por IA", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => Promise.resolve({
        ok: true,
        json: async () => url.endsWith("/archivados") || url.endsWith("/aprobados") ? [] : [
          {
            id: 1,
            nombre_completo: "Ana Pérez",
            cargo_postulado: "Analista",
            origen: "Externo",
            etiquetas_ia: ["Experiencia técnica"]
          },
          {
            id: 2,
            nombre_completo: "Luis Soto",
            cargo_postulado: "Técnico",
            origen: "Interno",
            etiquetas_ia: ["Trabajo en equipo"]
          }
        ]
      }))
    );

    render(
      <MemoryRouter>
        <CandidatosPage />
      </MemoryRouter>
    );

    expect(await screen.findByText("Ana Pérez")).not.toBeNull();
    expect(screen.getByText("Luis Soto")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Experiencia técnica" }));

    expect(screen.getByText("Ana Pérez")).not.toBeNull();
    expect(screen.queryByText("Luis Soto")).toBeNull();
    expect(screen.getByRole("button", { name: "Limpiar filtros" })).not.toBeNull();
  });

  it("muestra descartados y reprobados en el listado inferior", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => Promise.resolve({
        ok: true,
        json: async () => url.endsWith("/archivados")
          ? [{ id: 3, nombre_completo: "Eva Díaz", cargo_postulado: "Analista", origen: "Interno", estado: "Reprobado", fecha_cierre: "03-11-2026" }]
          : url.endsWith("/aprobados")
            ? [{ id: 4, nombre_completo: "Ana Pérez", correo: "ana@example.com", telefono: "+56912345678", cargo_postulado: "Analista", origen: "Externo" }]
            : []
      }))
    );

    render(
      <MemoryRouter>
        <CandidatosPage />
      </MemoryRouter>
    );

    expect(await screen.findByText("Eva Díaz")).not.toBeNull();
    expect(screen.getByText("Reprobó la evaluación | Fecha: 03-11-2026")).not.toBeNull();
    expect(await screen.findByText("Ana Pérez")).not.toBeNull();
    expect(screen.getByText("Correo: ana@example.com | Teléfono: +56912345678")).not.toBeNull();
  });

  it("mueve a la lista inferior un candidato descartado aunque falle el correo", async () => {
    const fetchMock = vi.fn((url: string, options?: RequestInit) => {
      if (options?.method === "PATCH") {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            emailSent: false,
            candidato: { id: 1, estado: "Descartado", fecha_cierre: "03-11-2026" }
          })
        });
      }
      return Promise.resolve({
        ok: true,
        json: async () => url.endsWith("/archivados") || url.endsWith("/aprobados") ? [] : [
          { id: 1, nombre_completo: "Ana Pérez", cargo_postulado: "Analista", origen: "Externo", ruta_cv: "ana.pdf" }
        ]
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const alertSpy = vi.spyOn(window, "alert").mockImplementation(() => {});

    render(
      <MemoryRouter>
        <CandidatosPage />
      </MemoryRouter>
    );

    fireEvent.click(await screen.findByRole("button", { name: "Descartar" }));

    expect(await screen.findByText("Descartado | Fecha: 03-11-2026")).not.toBeNull();
    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:3001/api/candidatos/1/descartar",
      expect.objectContaining({
        method: "PATCH",
        headers: expect.any(Headers)
      })
    );
    expect(alertSpy).toHaveBeenCalledWith(expect.stringContaining("Candidato descartado"));
  });
});
