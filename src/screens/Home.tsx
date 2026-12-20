import { useState, type MouseEvent } from "react";
import { ensureSession, supabase, type Bill } from "../lib/supabase";
import { storedName } from "../lib/format";
import { go } from "../App";
import { loadDemoReceipt } from "../lib/demo";
import { Brand, ColorMark } from "../components/Logo";
import { ModalSheet } from "../components/ModalSheet";

const STEPS = [
  ["01", "Suben los gastos", "Una foto de la boleta o anotados a mano, de una salida o de un viaje entero."],
  ["02", "Cada uno marca lo suyo", "Entran con un QR o un link, ponen su nombre y marcan lo que les toca. Lo compartido se divide parejo."],
  ["03", "La cuenta cuadra", "Cada uno ve cuánto debe y a quién, con propinas y descuentos repartidos parejo."],
];
const GAMES = [["Reflejos", "Toca primero"], ["Pulso", "Para en el segundo exacto"], ["Latido de mesa", "Todos juntos"]];
const BETS = [
  ["Recargo de 5 a 20%", "El último paga ese % extra sobre lo que sumó; los demás se reparten ese descuento."],
];
const EXAMPLE = [["Ana", "$38.200"], ["Tú", "$52.400"], ["Diego", "$52.000"], ["Sofi", null]] as const;
/** [título, texto corto (móvil), texto largo (escritorio)] */
const OCCASIONS = [
  ["Comida o bar", "Cada uno marca lo que pidió.", "Foto de la boleta y cada uno marca lo que pidió."],
  ["Asado en casa", "Carne, carbón y bebidas al pozo.", "Carne, carbón y bebidas al pozo, aunque haya pagado uno solo."],
  ["Viaje o paseo", "Bencina, peajes, cabaña y súper.", "Bencina, peajes, cabaña y súper, sumados día a día."],
  ["Regalo grupal", "Uno compra, todos ponen su parte.", "Uno compra y todos ponen su parte, sin perseguir a nadie."],
  ["Casa compartida", "Arriendo, cuentas y el aseo.", "Arriendo, cuentas del mes y el aseo, claros para todos."],
  ["Panorama", "Entradas, Uber y la previa.", "Entradas, Uber y la previa, en una sola cuenta."],
];
const SCREENS = [
  ["01", "Crea la salida", "/pantallas/salidas.png", "Pantalla Mis salidas, con la salida en curso y las anteriores"],
  ["02", "Saca la foto", "/pantallas/foto.png", "Pantalla de la cámara encuadrando la boleta"],
  ["03", "Revisa lo que leímos", "/pantallas/verificar.png", "Pantalla para revisar los ítems leídos de la boleta"],
  ["04", "Comparte el QR", "/pantallas/qr.png", "Pantalla con el QR y el código para invitar"],
];
const scrollTo = (id: string) => (e: MouseEvent) => { e.preventDefault(); document.getElementById(id)?.scrollIntoView({ behavior: "smooth" }); };

export default function Home({ hasSession }: { hasSession: boolean }) {
  const [askTrigger, setAskTrigger] = useState<HTMLButtonElement | null>(null);
  const [name, setName] = useState(storedName.get());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [demo, setDemo] = useState(false);

  async function newBill() {
    const n = name.trim();
    if (!n) return setError("Escribe tu nombre para que la mesa sepa quién eres.");
    setBusy(true); setError(null);
    storedName.set(n);
    try { await ensureSession(); } catch (e) { setBusy(false); return setError(e instanceof Error ? e.message : String(e)); }
    const { data, error } = await supabase.rpc("create_bill", { host_name: n });
    if (error) { setBusy(false); return setError(error.message); }
    const id = (data as Bill).id;
    if (demo) {
      try { await loadDemoReceipt(id); } catch (e) { setBusy(false); return setError(e instanceof Error ? e.message : String(e)); }
      setBusy(false);
      return go(`/b/${id}/revision`);
    }
    setBusy(false);
    go(`/b/${id}/boleta`);
  }

  const start = (trigger: HTMLButtonElement, withDemo = false) => { setError(null); setDemo(withDemo); setAskTrigger(trigger); };

  return (
    <div className="home">
      <div className="wide" style={{ paddingTop: 20 }}>
        <header className="topbar" style={{ minHeight: 40 }}>
          <Brand large />
          <nav className="nav-desktop" aria-label="Principal">
            <a href="#ocasiones" className="ink-2" style={{ fontSize: 15, fontWeight: 500 }} onClick={scrollTo("ocasiones")}>Ocasiones</a>
            <a href="#como" className="ink-2" style={{ fontSize: 15, fontWeight: 500 }} onClick={scrollTo("como")}>Cómo funciona</a>
            <a href="#pantallas" className="ink-2" style={{ fontSize: 15, fontWeight: 500 }} onClick={scrollTo("pantallas")}>Así se ve</a>
            <a href="#/unirse" className="btn btn-ghost btn-md">Tengo un código</a>
          </nav>
        </header>

        <section className="hero-grid">
          <div>
            <ColorMark className="home-hero-art" />
            <p className="eyebrow" style={{ margin: "28px 0 14px" }}>Sin momento incómodo</p>
            <h1 className="hero"><span className="dim">La cuenta</span><br />es de todos.</h1>
            <p className="lede" style={{ marginTop: 16 }}>
              La comida, el asado, el viaje o el regalo de cumpleaños. Nadie hace de cobrador ni saca la calculadora: cada uno marca lo suyo<span className="show-d"> desde su teléfono</span> y la cuenta se arma sola, a la vista de todos.
            </p>
            <div className="hero-ctas" style={{ marginTop: 28, display: "flex", flexDirection: "column", gap: 12 }}>
              <button className="btn btn-primary" aria-haspopup="dialog" onClick={(e) => start(e.currentTarget)}>Crear una cuenta</button>
              <button className="btn btn-brasa" aria-haspopup="dialog" onClick={(e) => start(e.currentTarget, true)}>Probar sin boleta</button>
              <a href="#/unirse" className="btn btn-ghost">Tengo un código</a>
              <p className="eyebrow show-m" style={{ textAlign: "center", marginTop: 4 }}>Sin instalar nada · Sin registrarte</p>
              <p className="eyebrow show-d" style={{ fontSize: 13 }}>Sin registrarte · Entras con un QR o un link</p>
            </div>
            {hasSession && <a href="#/salidas" className="btn btn-ghost" style={{ marginTop: 12 }}>Ver mis salidas</a>}
          </div>

          <div className="panel live" aria-label="Ejemplo de un grupo">
            <div className="topbar">
              <p className="eyebrow row" style={{ gap: 8 }}><span className="dot" style={{ width: 8, height: 8, background: "var(--menta)" }} />Paseo a la playa · ejemplo</p>
              <p className="eyebrow">4 personas</p>
            </div>
            <p style={{ marginTop: 20, fontSize: 13, fontWeight: 500, color: "var(--on-panel-muted)" }}>Total del grupo</p>
            <p className="num" style={{ marginTop: 6, fontSize: 64, fontWeight: 500, lineHeight: .95, letterSpacing: "-.045em" }}>$184.000</p>
            <div className="bar" style={{ marginTop: 20 }}><div style={{ width: "77.5%" }} /></div>
            <p style={{ marginTop: 10, fontSize: 13, color: "var(--on-panel-muted)" }}>9 de 12 gastos con dueño · $142.600 asignados</p>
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

        <section id="ocasiones" className="occasions" style={{ marginTop: 56, paddingTop: 40, borderTop: "1px solid var(--line)" }}>
          <p className="eyebrow" style={{ marginBottom: 12 }}>Para cualquier ocasión</p>
          <h2 className="sec">Con la familia, los amigos o la pega.</h2>
          <div className="occasion-grid">
            {OCCASIONS.map(([t, short, long]) => (
              <div key={t} className="occasion">
                <p className="t">{t}</p>
                <p className="d"><span className="show-m">{short}</span><span className="show-d">{long}</span></p>
              </div>
            ))}
          </div>
        </section>

        <section className="problem" style={{ marginTop: 56, paddingTop: 40, borderTop: "1px solid var(--line)" }}>
          <div>
            <p className="eyebrow" style={{ marginBottom: 12 }}>El problema</p>
            <h2 className="sec">Dividir la cuenta no debería ser un trámite.</h2>
          </div>
          <p className="lede" style={{ marginTop: 14 }}>
            Siempre pasa igual: uno paga todo, otro anota en el chat, alguien calcula y otro termina poniendo de más por no decir nada. Divider se encarga de esa parte. No hay líder, no hay cobrador y nadie queda como el pesado.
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

        <section id="pantallas" className="screens">
          <div className="screens-head">
            <div>
              <p className="eyebrow" style={{ marginBottom: 12 }}>Así se ve</p>
              <h2 className="sec">De la boleta al QR en un minuto.</h2>
            </div>
            <p className="lede">Crea la salida, saca la foto, revisa lo que leímos y comparte el código. El resto lo hace cada uno desde su teléfono.</p>
          </div>
          <div className="screens-grid">
            {SCREENS.map(([n, t, src, alt]) => (
              <figure key={n} className="screen">
                <div className="phone"><img src={src} alt={alt} width={390} height={844} loading="lazy" /></div>
                <figcaption><span className="mono muted">{n}</span> {t}</figcaption>
              </figure>
            ))}
          </div>
        </section>

        <section className="panel games">
          <div>
            <p className="eyebrow" style={{ marginBottom: 12 }}>Para ponerle sazón</p>
            <h2 className="sec">¿Se la juegan?</h2>
            <p style={{ marginTop: 14, fontSize: 16, lineHeight: 1.5, color: "var(--on-panel-2)" }}>
              Antes de pagar, el grupo puede jugar tres minijuegos rápidos. Quien queda último cumple la apuesta que eligieron antes de empezar.
            </p>
            <div style={{ marginTop: 24, display: "flex", flexDirection: "column", gap: 8 }}>
              {GAMES.map(([g, d]) => <div key={g} className="game-row"><span>{g}</span><span>{d}</span></div>)}
            </div>
          </div>
          <div>
            <p className="eyebrow" style={{ margin: "28px 0 12px" }}>La apuesta</p>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {BETS.map(([t, d]) => <div key={t} className="bet"><p>{t}</p><p>{d}</p></div>)}
            </div>
            <div className="rule-brasa" style={{ marginTop: 20 }} />
            <p style={{ marginTop: 16, fontSize: 14, lineHeight: 1.5, color: "var(--on-panel-2)" }}>
              Siempre opcional y apagado por defecto. La apuesta se juega dentro de la cuenta: el total nunca cambia.
            </p>
          </div>
        </section>

        <section className="final-cta" style={{ marginTop: 40, paddingBottom: 32, display: "flex", flexDirection: "column", gap: 12 }}>
          <h2 className="sec">La próxima cuenta, que sea de todos.</h2>
          <div><button className="btn btn-primary btn-block" aria-haspopup="dialog" onClick={(e) => start(e.currentTarget)}>Crear una cuenta</button></div>
          <p className="eyebrow" style={{ textAlign: "center", marginTop: 4 }}>Sin instalar nada · Sin registrarte</p>
        </section>
      </div>

      {askTrigger && (
        <ModalSheet labelledBy="ask-title" trigger={askTrigger} onDismiss={() => setAskTrigger(null)} dismissible={!busy}>
          <form className="sheet" onSubmit={(e) => { e.preventDefault(); void newBill(); }}>
            <h2 id="ask-title" style={{ fontSize: 28, letterSpacing: "-.03em" }}>¿Cómo te llamas?</h2>
            <p className="lede" style={{ fontSize: 15 }}>{demo ? "Así te ve la mesa. Cargamos las suscripciones de IA de una startup para que las dividas con tu equipo." : "Así te ve la mesa. Después fotografías la boleta."}</p>
            <label className="field-label">
              <span className="eyebrow">Tu nombre</span>
              <input className="field" data-sheet-focus value={name} maxLength={40} placeholder="Ej: Cata" autoComplete="given-name"
                onChange={(e) => setName(e.target.value)} />
            </label>
            {error && <div className="error">{error}</div>}
            <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
              {busy && <span className="spinner" />} Abrir la mesa
            </button>
            <button className="btn btn-ghost btn-block" type="button" onClick={() => setAskTrigger(null)} disabled={busy}>Cancelar</button>
          </form>
        </ModalSheet>
      )}
    </div>
  );
}
