import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Topbar from "./Topbar";

describe("Topbar", () => {
  it("muestra el nombre y rol del usuario autenticado", () => {
    localStorage.setItem(
      "usuario_autenticado",
      JSON.stringify({ nombre: "Ana Pérez", rol: "Analista" })
    );

    render(
      <MemoryRouter>
        <Topbar />
      </MemoryRouter>
    );

    expect(screen.getByText("Ana Pérez")).not.toBeNull();
    expect(screen.getByText("Analista")).not.toBeNull();
    expect(screen.getByRole("img", { name: "AquaChile" })).not.toBeNull();
    expect(screen.getByRole("combobox", { name: "Faena activa" })).not.toBeNull();
  });

  it("permite plegar la sidebar desde la topbar", () => {
    localStorage.removeItem("sidebar_collapsed");

    render(
      <MemoryRouter>
        <Topbar />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole("button", { name: "Contraer menú" }));

    expect(screen.getByRole("button", { name: "Expandir menú" })).not.toBeNull();
    expect(localStorage.getItem("sidebar_collapsed")).toBe("true");
  });
});
