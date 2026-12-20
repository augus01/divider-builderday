import { afterEach, describe, expect, it, vi } from "vitest";
import { shareLink } from "./shareLink";

const invite = { url: "https://divider.example/#/m/ABC123", text: "Súmate a la mesa" };

afterEach(() => vi.unstubAllGlobals());

describe("shareLink", () => {
  it("comparte el link con el menú nativo sin copiarlo", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const writeText = vi.fn();
    vi.stubGlobal("navigator", { share, clipboard: { writeText } });

    expect(await shareLink(invite)).toBeNull();
    expect(share).toHaveBeenCalledWith({ title: "Divider", ...invite });
    expect(writeText).not.toHaveBeenCalled();
  });

  it("no copia ni avisa cuando el usuario cancela", async () => {
    const share = vi.fn().mockRejectedValue(new DOMException("Cancelado", "AbortError"));
    const writeText = vi.fn();
    vi.stubGlobal("navigator", { share, clipboard: { writeText } });

    expect(await shareLink(invite)).toBeNull();
    expect(writeText).not.toHaveBeenCalled();
  });

  it.each([
    undefined,
    vi.fn().mockRejectedValue(new DOMException("Sin permiso", "NotAllowedError")),
  ])("copia el link y avisa si el menú nativo no está disponible o falla (%j)", async (share) => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { share, clipboard: { writeText } });

    expect(await shareLink(invite)).toBe("Link copiado");
    expect(writeText).toHaveBeenCalledWith(invite.url);
  });

  it.each([
    undefined,
    { writeText: vi.fn().mockRejectedValue(new DOMException("Sin permiso", "NotAllowedError")) },
  ])("muestra el link si el portapapeles no está disponible o falla (%j)", async (clipboard) => {
    vi.stubGlobal("navigator", { clipboard });

    expect(await shareLink(invite)).toBe(invite.url);
  });
});
