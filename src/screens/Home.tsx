import { useState } from "react";
import { supabase, type Bill } from "../lib/supabase";
import { storedName } from "../lib/format";
import { go } from "../App";
import { Brand, ColorMark } from "../components/Logo";

const STEPS = [
  ["01", "Una foto", "Alguien fotografía la boleta y Divider la transcribe tal como está impresa."],
  ["02", "Cada uno elige", "Entran con un QR, ponen su nombre y tocan lo que comieron. Nadie lidera."],
  ["03", "La cuenta cuadra", "Cada uno ve cuánto debe, con propina y descuentos repartidos parejo."],
];
const GAMES = [["Reflejos", "Toca primero"], ["Pulso", "Para en el segundo exacto"], ["Latido de mesa", "Todos juntos"]];
const BETS = [
  ["Recargo de 5 a 20%", "El último paga un poco más y los demás reciben ese descuento."],
  ["Invita una ronda", "Un trago para cada uno, cada cual elige el suyo."],
  ["Un reto", "Apodo oficial, mímica exprés o un brindis de 15 segundos."],
];
const EXAMPLE = [["Ana", "$3.200"], ["Tú", "$15.100"], ["Diego", "$7.800"], ["Sofi", null]] as const;

export default function Home() {
  const [asking, setAsking] = useState(false);
  const [name, setName] = useState(storedName.get());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function newBill() {
    const n = name.trim();
    if (!n) return setError("Escribe tu nombre para que la mesa sepa quién eres.");
    setBusy(true); setError(null);
    storedName.set(n);
    const { data, error } = await supabase.rpc("create_bill", { host_name: n });
    setBusy(false);
    if (error) return setError(error.message);
    go(`/b/${(data as Bill).id}/boleta`);
  }

  const start = () => { setError(null); setAsking(true); };

  return (
    <div className="home">
      <div className="wide" style={{ paddingTop: 20 }}>
        <header className="topbar" style={{ minHeight: 40 }}>
          <Brand large />
          <nav className="nav-desktop" aria-label="Principal">
            <a href="#como" className="ink-2" style={{ fontSize: 15, fontWeight: 500 }}
              onClick={(e) => { e.preventDefault(); document.getElementById("como")?.scrollIntoView({ behavior: "smooth" }); }}>
              Cómo funciona
            </a>
            <a href="#/unirse" className="btn btn-ghost btn-md">Tengo un código</a>
          </nav>
        </header>

        <section className="hero-grid">
          <div>
            <ColorMark className="home-hero-art" />
            <p className="eyebrow" style={{ margin: "28px 0 14px" }}>Sin momento incómodo</p>
            <h1 className="hero"><span className="dim">La cuenta</span><br />es de la mesa.</h1>
            <p className="lede" style={{ marginTop: 16 }}>
              Nadie hace de cobrador. Nadie saca la calculadora mientras los demás esperan. Cada uno toca lo que comió y la cuenta se arma sola, a la vista de todos.
            </p>
            <div className="hero-ctas" style={{ marginTop: 28, display: "flex", flexDirection: "column", gap: 12 }}>
              <button className="btn btn-primary" onClick={start}>Sacar foto de la boleta</button>
              <a href="#/unirse" className="btn btn-ghost">Tengo un código</a>
              <p className="eyebrow" style={{ textAlign: "center", marginTop: 4 }}>Sin instalar nada · Sin registrarte</p>
            </div>
          </div>

          <div className="panel live" aria-label="Ejemplo de una mesa">
            <div className="topbar">
              <p className="eyebrow row" style={{ gap: 8 }}><span className="dot" style={{ width: 8, height: 8, background: "var(--menta)" }} />Mesa de ejemplo</p>
              <p className="eyebrow">4 personas</p>
            </div>
            <p style={{ marginTop: 20, fontSize: 13, fontWeight: 500, color: "var(--on-panel-muted)" }}>Total de la mesa</p>
            <p className="num" style={{ marginTop: 6, fontSize: 64, fontWeight: 500, lineHeight: .95, letterSpacing: "-.045em" }}>$36.000</p>
            <div className="bar" style={{ marginTop: 20 }}><div style={{ width: "72.5%" }} /></div>
            <p style={{ marginTop: 10, fontSize: 13, color: "var(--on-panel-muted)" }}>3 de 5 ítems con dueño · $26.100 asignados</p>
            <div style={{ marginTop: 20, borderTop: "1px solid var(--panel-line)" }}>
              {EXAMPLE.map(([who, amt]) => (
                <div key={who} className="debe-row" style={{ height: 52, justifyContent: "space-between" }}>
                  <span style={{ fontSize: 15, fontWeight: 500 }}>{who}</span>
                  {amt ? <span className="num" style={{ fontSize: 15 }}>{amt}</span> : <span style={{ fontSize: 13, color: "var(--on-panel-muted)" }}>Eligiendo</span>}
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="problem" style={{ marginTop: 56, paddingTop: 40, borderTop: "1px solid var(--line)" }}>
          <div>
            <p className="eyebrow" style={{ marginBottom: 12 }}>El problema</p>
            <h2 className="sec">Dividir la cuenta no debería ser un trámite.</h2>
          </div>
          <p className="lede" style={{ marginTop: 14 }}>
            Siempre pasa igual: uno anota, otro calcula, todos miran el teléfono y alguien termina pagando de más por no decir nada. Divider saca ese momento de la mesa. No hay líder, no hay cobrador y nadie queda como el pesado.
          </p>
        </section>

        <section id="como" className="steps" aria-label="Cómo funciona">
          {STEPS.map(([n, t, d]) => (
            <div key={n} className="step">
              <p className="n">{n}</p>
              <div><h3>{t}</h3><p>{d}</p></div>
            </div>
          ))}
        </section>

        <section className="panel games">
          <div>
            <p className="eyebrow" style={{ marginBottom: 12 }}>Para ponerle sazón</p>
            <h2 className="sec">¿Se la juegan?</h2>
            <p style={{ marginTop: 14, fontSize: 16, lineHeight: 1.5, color: "var(--on-panel-2)" }}>
              Antes de pagar, la mesa puede jugar tres minijuegos rápidos. Quien queda último cumple la apuesta que la mesa eligió antes de empezar.
            </p>
            <div style={{ marginTop: 24, display: "flex", flexDirection: "column", gap: 8 }}>
              {GAMES.map(([g, d]) => <div key={g} className="game-row"><span>{g}</span><span>{d}</span></div>)}
            </div>
          </div>
          <div>
            <p className="eyebrow" style={{ margin: "28px 0 12px" }}>Elijan la apuesta</p>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {BETS.map(([t, d]) => <div key={t} className="bet"><p>{t}</p><p>{d}</p></div>)}
            </div>
            <div className="rule-brasa" style={{ marginTop: 20 }} />
            <p style={{ marginTop: 16, fontSize: 14, lineHeight: 1.5, color: "var(--on-panel-2)" }}>
              Siempre opcional y apagado por defecto. La apuesta se juega dentro de la cuenta: el total de la mesa nunca cambia.
            </p>
          </div>
        </section>

        <section className="final-cta" style={{ marginTop: 40, paddingBottom: 32, display: "flex", flexDirection: "column", gap: 12 }}>
          <h2 className="sec">La próxima cuenta, que sea de la mesa.</h2>
          <div><button className="btn btn-primary btn-block" onClick={start}>Sacar foto de la boleta</button></div>
          <p className="eyebrow" style={{ textAlign: "center", marginTop: 4 }}>Sin instalar nada · Sin registrarte</p>
        </section>
      </div>

      {asking && (
        <div className="sheet-bg" onClick={(e) => e.target === e.currentTarget && !busy && setAsking(false)}>
          <form className="sheet" role="dialog" aria-modal="true" aria-labelledby="ask-title"
            onSubmit={(e) => { e.preventDefault(); void newBill(); }}>
            <h2 id="ask-title" style={{ fontSize: 28, letterSpacing: "-.03em" }}>¿Cómo te llamas?</h2>
            <p className="lede" style={{ fontSize: 15 }}>Así te ve la mesa. Después fotografías la boleta.</p>
            <label className="field-label">
              <span className="eyebrow">Tu nombre</span>
              <input className="field" autoFocus value={name} maxLength={40} placeholder="Ej: Cata" autoComplete="given-name"
                onChange={(e) => setName(e.target.value)} />
            </label>
            {error && <div className="error">{error}</div>}
            <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
              {busy && <span className="spinner" />} Abrir la mesa
            </button>
            <button className="btn btn-ghost btn-block" type="button" onClick={() => setAsking(false)} disabled={busy}>Cancelar</button>
          </form>
        </div>
      )}
    </div>
  );
}
