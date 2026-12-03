import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiFetch } from "./api";

describe("apiFetch", () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.removeItem("access_token");
  });

  it("agrega el JWT al header Authorization y conserva los headers existentes", async () => {
    sessionStorage.setItem("access_token", "jwt-de-prueba");
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);

    await apiFetch("http://localhost:3001/api/candidatos", {
      headers: { "Content-Type": "application/json" }
    });

    const options = fetchMock.mock.calls[0][1] as RequestInit;
    const headers = new Headers(options.headers);
    expect(headers.get("Authorization")).toBe("Bearer jwt-de-prueba");
    expect(headers.get("Content-Type")).toBe("application/json");
  });
});
