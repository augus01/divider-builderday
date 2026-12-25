import { useState } from "react";
import { supabase, type Bill } from "../lib/supabase";
import { money, storedName } from "../lib/format";
import { useSalidas, type Salida } from "../lib/useSalidas";
import { go } from "../App";
import { loadDemoReceipt } from "../lib/demo";
import { Brand } from "../components/Logo";
import { LogoLoader } from "../components/LogoLoader";

const Plus = ({ size = 20 }: { size?: number }) => (
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
);

function shortDate(iso: string) {
  const d = new Date(iso);
  if (d.toDateString() === new Date().toDateString()) return "Hoy";
  return d.toLocaleDateString("es-CL", { day: "numeric", month: "short" }).replace(".", "");
}
const people = (n: number) => `${n} ${n === 1 ? "persona" : "personas"}`;
const title = (s: Salida) => s.merchant?.trim() || "Salida sin nombre";

export default function Salidas({ uid }: { uid: string }) {
  const { salidas, loading, error: loadError, retry } = useSalidas(uid);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = salidas.filter((s) => s.status !== "closed");
  const past = salidas.filter((s) => s.status === "closed");

  async function nueva(demo = false) {
    const name = storedName.get().trim();
    if (!name) return go("/inicio");
    setBusy(true); setError(null);
    try {
      const { data, error } = await supabase.rpc("create_bill", { host_name: name });
      if (error) throw error;
      const id = (data as Bill).id;
      if (demo) await loadDemoReceipt(id);
      go(`/b/${id}/${demo ? "division" : "boleta"}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const cta = (cls: string) => (
    <button className={`btn btn-primary ${cls}`} onClick={() => nueva()} disabled={busy}>
      <Plus size={cls.includes("btn-md") ? 18 : 20} />{busy ? "Creando…" : "Nueva salida"}
    </button>
  );

  const loader = <LogoLoader key="loader" label="Cargando tus salidas…" ready={!loading} />;
  if (loading) return <>{loader}</>;

  return (
    <>
    {loader}
    <div className="salidas">
      <div className="wide">
        <header className="topbar salidas-top">
          <Brand />
          <div className="row" style={{ gap: 16 }}>
            <button className="btn btn-brasa btn-sm salidas-code" onClick={() => nueva(true)} disabled={busy}>Probar sin boleta</button>
            <a href="#/unirse" className="btn btn-ghost btn-sm salidas-code">Tengo un código</a>
            <span className="salidas-desk">{cta("btn-md")}</span>
          </div>
        </header>

        <div className="salidas-head">
          <h1>Mis salidas</h1>
          <p className="lede salidas-desk">Lo que está abierto y lo que ya quedó cerrado, con lo que pagaste.</p>
        </div>

        {error && <div className="error" style={{ marginBottom: 16 }}>{error}</div>}
        {loadError ? (
          <div className="stack">
            <div className="error" role="alert">No pudimos cargar tus salidas.</div>
            <button type="button" className="btn btn-ghost btn-md" style={{ alignSelf: "flex-start" }} onClick={retry}>
              Reintentar
            </button>
          </div>
        ) : !salidas.length && <p className="muted">Todavía no tienes salidas.</p>}

        {open.length > 0 && (
          <section aria-label="En curso">
            <p className="eyebrow" style={{ marginBottom: 12 }}>En curso</p>
            <div className="salidas-grid">
              {open.map((s) => (
                <a key={s.billId} href={`#/b/${s.billId}${s.status === "review" ? "/division" : ""}`} className="panel salida-live">
                  <div className="topbar" style={{ minHeight: 0 }}>
                    <p className="eyebrow row" style={{ gap: 8, fontWeight: 500 }}>
                      <span className="dot" style={{ width: 8, height: 8, background: "var(--menta)" }} />
                      {s.status === "open" ? "En vivo" : "Revisando boleta"} · {people(s.people)}
                    </p>
                    <p className="eyebrow">{shortDate(s.date)}<span className="salidas-desk"> · {s.code}</span></p>
                  </div>
                  <p className="salida-live-title">{title(s)}</p>
                  {s.live && (
                    <>
                      <div className="bar"><div style={{ width: `${s.live.pct}%` }} /></div>
                      <div className="topbar" style={{ marginTop: 10, minHeight: 0 }}>
                        <span style={{ fontSize: 13, color: "var(--on-panel-2)" }}>
                          {s.live.items ? `${s.live.owned} de ${s.live.items} ítems con dueño` : "En partes iguales"}
                          <span className="salidas-desk"> · Total {money(s.total, s.currency)}</span>
                        </span>
                        <span className="num salida-live-amt">Tu parte {money(s.live.myPart, s.currency)}</span>
                      </div>
                    </>
                  )}
                </a>
              ))}
            </div>
          </section>
        )}

        {past.length > 0 && (
          <section aria-label="Anteriores" style={{ marginTop: open.length ? 28 : 0 }}>
            <p className="eyebrow" style={{ marginBottom: 12 }}>Anteriores</p>
            <div className="list">
              {past.map((s) => (
                <a key={s.billId} href={`#/b/${s.billId}`} className="list-row salida-row">
                  <div style={{ minWidth: 0, flex: "1 1 auto" }}>
                    <p className="name">{title(s)}</p>
                    <p className="sub">{shortDate(s.date)} · {people(s.people)}</p>
                  </div>
                  <p className="num salidas-desk salida-total">{money(s.total, s.currency)}</p>
                  <span className="pill pill-gray num">Pagaste {money(s.amountDue, s.currency)}</span>
                </a>
              ))}
            </div>
          </section>
        )}

        <div className="sticky-cta salidas-mob">{cta("btn-block")}</div>
      </div>
    </div>
    </>
  );
}
