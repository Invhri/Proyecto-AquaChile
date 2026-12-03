import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import CalendarioPage from "./CalendarioPage";

describe("CalendarioPage", () => {
  it("muestra eventos mensuales en modo de solo lectura", async () => {
    const now = new Date();
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const eventDate = `${month}-15T12:00:00-03:00`;
    const fetchMock = vi.fn((url: string) => Promise.resolve({
      ok: true,
      json: async () => url.includes("/api/calendario/eventos")
        ? [{
          id: "event-1",
          summary: "Eva Soto - Ana Pérez",
          description: "Cargo: Analista",
          start: { dateTime: eventDate },
          end: { dateTime: eventDate }
        }]
        : { candidatos: 1, solicitudesActivas: 0, evaluacionesPendientes: 0, efectividad: 0, ingresosMes: 0 }
    }));
    vi.stubGlobal("fetch", fetchMock);
    localStorage.setItem("usuario_autenticado", JSON.stringify({ rol: "Profesional Evaluador" }));

    render(
      <MemoryRouter>
        <CalendarioPage />
      </MemoryRouter>
    );

    const eventTitle = await screen.findByText(/Eva Soto - Ana Pérez/);
    fireEvent.click(eventTitle);
    expect(await screen.findByText("Cargo: Analista")).not.toBeNull();
    expect(screen.queryByRole("button", { name: /editar|crear/i })).toBeNull();
    expect(fetchMock).toHaveBeenCalledWith(
      `http://localhost:3001/api/calendario/eventos?mes=${month}`,
      expect.objectContaining({ headers: expect.any(Headers) })
    );
  });

  it("informa cuando el calendario no tiene eventos en el mes", async () => {
    vi.stubGlobal("fetch", vi.fn((url: string) => Promise.resolve({
      ok: true,
      json: async () => url.includes("/api/calendario/eventos")
        ? []
        : { candidatos: 0, solicitudesActivas: 0, evaluacionesPendientes: 0, efectividad: 0, ingresosMes: 0 }
    })));

    render(
      <MemoryRouter>
        <CalendarioPage />
      </MemoryRouter>
    );

    expect(await screen.findByText("No hay eventos programados para este mes.")).not.toBeNull();
  });
});
