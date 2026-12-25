import { lazy, Suspense, useEffect, useState } from "react";
import { ensureSession } from "./lib/supabase";
import { Brand } from "./components/Logo";
import { LogoLoader } from "./components/LogoLoader";
import Home from "./screens/Home";

const Join = lazy(() => import("./screens/Join"));
const Upload = lazy(() => import("./screens/Upload"));
const Review = lazy(() => import("./screens/Review"));
const Mesa = lazy(() => import("./screens/Mesa"));
const Ronda = lazy(() => import("./screens/Ronda"));
const Reflejos = lazy(() => import("./screens/Reflejos"));
const Ranking = lazy(() => import("./screens/Ranking"));
const Invitar = lazy(() => import("./screens/Invitar"));
const Salidas = lazy(() => import("./screens/Salidas"));

type BillView = "upload" | "review" | "equal" | "invite" | "table" | "ronda" | "reflejos" | "ranking" | "minijuegos";
type Route =
  | { name: "landing" }
  | { name: "salidas" }
  | { name: "join"; code?: string }
  | { name: BillView; billId: string; arg?: string };

const VIEWS: Record<string, BillView> = {
  boleta: "upload", revision: "review", pareja: "equal", qr: "invite", ronda: "ronda", reflejos: "reflejos", ranking: "ranking",
  minijuegos: "minijuegos", detalle: "table",
};

function parseHash(): Route {
  const [, a, b, view, arg] = location.hash.replace(/^#/, "").split("/");
  if (a === "unirse") return { name: "join" };
  if (a === "salidas") return { name: "salidas" };
  if (a === "m" && b) return { name: "join", code: b };
  if (a === "b" && b) return { name: VIEWS[view ?? ""] ?? "table", billId: b, arg };
  return { name: "landing" };
}

export const go = (path: string) => { location.hash = path; };

/** Logo + nombre, enlazado al inicio. */
export const Wordmark = () => <Brand />;

function LoadingScreen({ message }: { message: string }) {
  return (
    <main className="app">
      <header className="topbar"><Brand /></header>
      <div className="row muted" role="status"><span className="spinner" aria-hidden="true" /> {message}</div>
    </main>
  );
}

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
  const salidas = route.name === "salidas";
  if (!uid) return salidas ? <LogoLoader label="Cargando tus salidas…" /> : <LoadingScreen message="Preparando la mesa…" />;

  return (
    <Suspense fallback={salidas ? <LogoLoader label="Cargando tus salidas…" /> : <LoadingScreen message="Cargando pantalla…" />}>
      {renderScreen(route, uid)}
    </Suspense>
  );
}

function renderScreen(route: Exclude<Route, { name: "landing" }>, uid: string) {
  switch (route.name) {
    case "salidas": return <Salidas uid={uid} />;
    case "join": return <Join code={route.code} />;
    case "upload": return <Upload key={route.arg} billId={route.billId} uid={uid} receiptId={route.arg} />;
    case "review":
    case "equal": return <Review key={route.arg} billId={route.billId} receiptId={route.arg} equal={route.name === "equal"} />;
    case "invite": return <Invitar billId={route.billId} uid={uid} fromMesa={route.arg === "mesa"} />;
    case "table": return <Mesa billId={route.billId} uid={uid} receiptId={route.arg} />;
    case "ronda": return <Ronda billId={route.billId} uid={uid} />;
    case "reflejos": return <Reflejos billId={route.billId} uid={uid} />;
    case "ranking": return <Ranking billId={route.billId} uid={uid} />;
    case "minijuegos": return <Ranking billId={route.billId} uid={uid} resultsOnly />;
  }
}
