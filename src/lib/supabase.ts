import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string;

export const envMissing = !url || !key;

export const supabase = createClient(url || "http://localhost", key || "missing", {
  auth: { persistSession: true, autoRefreshToken: true },
});

/** Garantiza una sesión anónima. Devuelve el user id. */
export async function ensureSession(): Promise<string> {
  if (envMissing) throw new Error("La app no está conectada a Supabase todavía. Intenta de nuevo en un momento.");
  const { data } = await supabase.auth.getSession();
  if (data.session) return data.session.user.id;
  const { data: anon, error } = await supabase.auth.signInAnonymously();
  if (error || !anon.user) {
    throw new Error(
      error?.message?.includes("Anonymous")
        ? "El login anónimo está desactivado en Supabase (Authentication → Sign In / Providers)."
        : error?.message ?? "No se pudo iniciar sesión",
    );
  }
  return anon.user.id;
}

export type Bill = {
  id: string;
  code: string;
  host_id: string;
  status: "draft" | "review" | "open" | "closed";
  merchant: string | null;
  currency: string;
  subtotal: number | null;
  discount_total: number;
  total: number | null;
  tip_pct: number;
  receipt_path: string | null;
  parse_ok: boolean | null;
  created_at?: string;
  closed_at?: string | null;
};

export type Item = {
  id: string;
  bill_id: string;
  receipt_id: string;
  kind: "item" | "discount";
  name: string;
  qty: number;
  unit_price: number | null;
  line_total: number;
  position: number;
};

/** Una boleta de la mesa. `review` = el anfitrión todavía no la confirma. */
export type Receipt = {
  id: string;
  bill_id: string;
  status: "review" | "open";
  split_mode: "items" | "equal";
  merchant: string | null;
  total: number | null;
  parse_ok: boolean | null;
  /** Miembro que la pagó; sin valor, el anfitrión. */
  paid_by?: string | null;
};
