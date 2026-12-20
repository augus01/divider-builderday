import { useEffect, useState } from "react";
import { ensureSession } from "./lib/supabase";
import { Brand } from "./components/Logo";
import Home from "./screens/Home";
import Join from "./screens/Join";
import Upload from "./screens/Upload";
import Review from "./screens/Review";
import Mesa from "./screens/Mesa";
import Ronda from "./screens/Ronda";
import Reflejos from "./screens/Reflejos";
import Ranking from "./screens/Ranking";
import Invitar from "./screens/Invitar";
import Salidas from "./screens/Salidas";

type BillView = "upload" | "review" | "invite" | "table" | "ronda" | "reflejos" | "ranking" | "minijuegos";
type Route =
  | { name: "landing" }
  | { name: "salidas" }
  | { name: "join"; code?: string }
  | { name: BillView; billId: string };

const VIEWS: Record<string, BillView> = {
  boleta: "upload", revision: "review", qr: "invite", ronda: "ronda", reflejos: "reflejos", ranking: "ranking",
  minijuegos: "minijuegos",
};

function parseHash(): Route {
  const [, a, b, view] = location.hash.replace(/^#/, "").split("/");
  if (a === "unirse") return { name: "join" };
  if (a === "salidas") return { name: "salidas" };
  if (a === "m" && b) return { name: "join", code: b };
  if (a === "b" && b) return { name: VIEWS[view ?? ""] ?? "table", billId: b };
  return { name: "landing" };
}

export const go = (path: string) => { location.hash = path; };

/** Logo + nombre, enlazado al inicio. */
export const Wordmark = () => <Brand />;

export default function App() {
  const [route, setRoute] = useState<Route>(parseHash);
  const [uid, setUid] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    const onHash = () => { setRoute(parseHash()); window.scrollTo(0, 0); };
    window.addEventListener("hashchange", onHash);
    ensureSession().then(setUid).catch((e) => setAuthError(e.message));
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  if (route.name === "landing") return <Home hasSession={uid !== null} />;

  if (authError) {
    return (
      <main className="app">
        <header className="topbar"><Brand /></header>
        <div className="error">{authError}</div>
        <a href="#/" className="btn btn-ghost btn-block">Volver al inicio</a>
      </main>
    );
  }
  if (!uid) {
    return <main className="app"><header className="topbar"><Brand /></header><div className="row muted"><span className="spinner" /> Preparando la mesa…</div></main>;
  }

  switch (route.name) {
    case "salidas": return <Salidas uid={uid} />;
    case "join": return <Join code={route.code} />;
    case "upload": return <Upload billId={route.billId} uid={uid} />;
    case "review": return <Review billId={route.billId} />;
    case "invite": return <Invitar billId={route.billId} uid={uid} />;
    case "table": return <Mesa billId={route.billId} uid={uid} />;
    case "ronda": return <Ronda billId={route.billId} uid={uid} />;
    case "reflejos": return <Reflejos billId={route.billId} uid={uid} />;
    case "ranking": return <Ranking billId={route.billId} uid={uid} />;
    case "minijuegos": return <Ranking billId={route.billId} uid={uid} resultsOnly />;
  }
}
