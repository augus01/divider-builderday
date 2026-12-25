import { lazy, startTransition, Suspense, useEffect, useLayoutEffect, useState } from "react";
import { ensureSession } from "./lib/supabase";
import { Brand } from "./components/Logo";
import { LogoLoader } from "./components/LogoLoader";
import Home from "./screens/Home";

const screens = {
  Join: () => import("./screens/Join"),
  Upload: () => import("./screens/Upload"),
  Dividir: () => import("./screens/Dividir"),
  Review: () => import("./screens/Review"),
  Mesa: () => import("./screens/Mesa"),
  Ronda: () => import("./screens/Ronda"),
  Reflejos: () => import("./screens/Reflejos"),
  Ranking: () => import("./screens/Ranking"),
  Invitar: () => import("./screens/Invitar"),
  Salidas: () => import("./screens/Salidas"),
};
const Join = lazy(screens.Join);
const Upload = lazy(screens.Upload);
const Dividir = lazy(screens.Dividir);
const Review = lazy(screens.Review);
const Mesa = lazy(screens.Mesa);
const Ronda = lazy(screens.Ronda);
const Reflejos = lazy(screens.Reflejos);
const Ranking = lazy(screens.Ranking);
const Invitar = lazy(screens.Invitar);
const Salidas = lazy(screens.Salidas);

type BillView = "upload" | "choose" | "review" | "items" | "equal" | "invite" | "table" | "ronda" | "reflejos" | "ranking" | "minijuegos";
type Route =
  | { name: "landing" }
  | { name: "salidas" }
  | { name: "join"; code?: string }
  | { name: BillView; billId: string; arg?: string };

const VIEWS: Record<string, BillView> = {
  boleta: "upload", division: "choose", revision: "review", items: "items", pareja: "equal", qr: "invite",
  ronda: "ronda", reflejos: "reflejos", ranking: "ranking", minijuegos: "minijuegos", detalle: "table",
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

export default function App() {
  const [route, setRoute] = useState<Route>(parseHash);
  const [uid, setUid] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    // Con la transición se sigue viendo la pantalla actual hasta que la nueva está lista.
    const onHash = () => startTransition(() => setRoute(parseHash()));
    window.addEventListener("hashchange", onHash);
    ensureSession().then(setUid).catch((e) => setAuthError(e.message));
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useLayoutEffect(() => { window.scrollTo(0, 0); }, [route]);

  const inApp = route.name !== "landing" && uid !== null;
  useEffect(() => {
    if (inApp) for (const load of Object.values(screens)) load().catch(() => { /* se reintenta al abrirla */ });
  }, [inApp]);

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
  const label = route.name === "salidas" ? "Cargando tus salidas…" : "Cargando pantalla…";
  if (!uid) return <LogoLoader label={label} />;

  return (
    <Suspense fallback={<LogoLoader label={label} />}>
      {renderScreen(route, uid)}
    </Suspense>
  );
}

function renderScreen(route: Exclude<Route, { name: "landing" }>, uid: string) {
  switch (route.name) {
    case "salidas": return <Salidas uid={uid} />;
    case "join": return <Join code={route.code} />;
    case "upload": return <Upload key={route.arg} billId={route.billId} uid={uid} receiptId={route.arg} />;
    case "choose": return <Dividir key={route.arg} billId={route.billId} receiptId={route.arg} />;
    case "review": return <Review key={route.arg} billId={route.billId} receiptId={route.arg} />;
    case "items":
    case "equal": return <Review key={`${route.name}/${route.arg}`} billId={route.billId} receiptId={route.arg} equal={route.name === "equal"} />;
    case "invite": return <Invitar billId={route.billId} uid={uid} fromMesa={route.arg === "mesa"} />;
    case "table": return <Mesa billId={route.billId} uid={uid} receiptId={route.arg} />;
    case "ronda": return <Ronda billId={route.billId} uid={uid} />;
    case "reflejos": return <Reflejos billId={route.billId} uid={uid} />;
    case "ranking": return <Ranking billId={route.billId} uid={uid} />;
    case "minijuegos": return <Ranking billId={route.billId} uid={uid} resultsOnly />;
  }
}
