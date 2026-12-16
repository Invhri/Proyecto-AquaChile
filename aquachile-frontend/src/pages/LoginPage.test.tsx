import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import LoginPage from "./LoginPage";

describe("LoginPage", () => {
  it("muestra un error al enviar el formulario vacío", async () => {
    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>
    );

    expect(screen.getAllByRole("img", { name: "AquaChile" })).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: /Ingresar al Sistema/ }));

    expect(await screen.findByText("Por favor, ingresa tu correo y contraseña.")).not.toBeNull();
  });

  it("permite mostrar y ocultar la contraseña usando el icono", () => {
    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>
    );

    const passwordInput = screen.getByPlaceholderText("••••••••••••");
    expect(passwordInput.getAttribute("type")).toBe("password");

    fireEvent.click(screen.getByRole("button", { name: "Mostrar contraseña" }));
    expect(passwordInput.getAttribute("type")).toBe("text");

    fireEvent.click(screen.getByRole("button", { name: "Ocultar contraseña" }));
    expect(passwordInput.getAttribute("type")).toBe("password");
  });
});
