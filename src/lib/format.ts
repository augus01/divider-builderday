import { currencyCode } from "../../supabase/functions/parse-receipt/normalize.ts";

export function money(n: number | null | undefined, currency = "CLP") {
  if (n == null) return "—";
  const code = currencyCode(currency);
  return new Intl.NumberFormat("es-CL", {
    maximumFractionDigits: 0,
    ...(code ? { style: "currency", currency: code } : {}),
  }).format(n);
}

/** Reduce la foto a ≤1600px y JPEG para que suba rápido y quepa en Bedrock. */
export async function compressImage(file: File, maxSide = 1600, quality = 0.85): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("No se pudo procesar la imagen"))), "image/jpeg", quality),
  );
}

export const storedName = {
  get: () => { try { return localStorage.getItem("divider:name") ?? ""; } catch { return ""; } },
  set: (v: string) => { try { localStorage.setItem("divider:name", v); } catch { /* sin storage */ } },
};
