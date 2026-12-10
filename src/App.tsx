import { useEffect, useState } from "react";
import { ensureSession } from "./lib/supabase";
import Home from "./screens/Home";
import Upload from "./screens/Upload";
import Review from "./screens/Review";

type Route =
  | { name: "home" }
  | { name: "upload"; billId: string }
  | { name: "review"; billId: string }
  | { name: "table"; billId: string };

function parseHash(): Route {
  const [, b, id, view] = location.hash.replace(/^#/, "").split("/");
  if (b === "b" && id) {
    if (view === "boleta") return { name: "upload", billId: id };
    if (view === "revision") return { name: "review", billId: id };
    return { name: "table", billId: id };
  }
  return { name: "home" };
}

export const go = (path: string) => { location.hash = path; };

export function Wordmark() {
  return (
    <a href="#/" className="wordmark" style={{ color: "inherit", textDecoration: "none" }} aria-label="Divider, inicio">
      <span className="slash" aria-hidden />Divider
    </a>
  );
}

export default function App() {
  const [route, setRoute] = useState<Route>(parseHash);
  const [uid, setUid] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    const onHash = () => setRoute(parseHash());
    window.addEventListener("hashchange", onHash);
    ensureSession().then(setUid).catch((e) => setAuthError(e.message));
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  if (authError) {
    return (
      <main className="app">
        <div className="topbar"><Wordmark /></div>
        <div className="error">{authError}</div>
      </main>
    );
  }
  if (!uid) {
    return <main className="app"><div className="topbar"><Wordmark /></div><div className="row muted"><span className="spinner" /> Preparando la mesa…</div></main>;
  }

  switch (route.name) {
    case "upload": return <Upload billId={route.billId} uid={uid} />;
    case "review": return <Review billId={route.billId} />;
    case "table":
      return (
        <main className="app">
          <div className="topbar"><Wordmark /></div>
          <section className="panel stack">
            <span className="eyebrow">Mesa</span>
            <h2>La mesa está abierta</h2>
            <p className="muted" style={{ margin: 0 }}>Aquí viene el QR y los reclamos en vivo.</p>
          </section>
        </main>
      );
    default: return <Home />;
  }
}
