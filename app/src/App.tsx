import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { FamilyPanel } from "./components/FamilyPanel";
import { TimelineCard } from "./components/Timeline";
import { TreeCard } from "./components/TreeView";
import { FieldGuide } from "./components/FieldGuide";
import { TooltipProvider } from "./components/Tooltip";
import { About } from "./components/About";
import { loadData, silhouetteUrl } from "./data";
import { fMa } from "./format";
import { StoreProvider, useStore } from "./state";
import type { AppData } from "./types";
import s from "./App.module.css";

// the cover brings three.js (the globe): its own chunk, loaded when the cover is shown
const Cover = lazy(() => import("./components/Cover").then((m) => ({ default: m.Cover })));

export default function App() {
  const [data, setData] = useState<AppData | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { loadData().then(setData, (e: Error) => setError(e.message)); }, []);

  if (error) return (
    <main className={s.layout}>
      <section className="card">
        <h2>Could not load the data</h2>
        <p>{error}</p>
        <p className="note">Run the scripts in <code>scripts/</code> first (see README), then <code>npm run dev</code> inside <code>app/</code>.</p>
      </section>
    </main>
  );
  if (!data) return <p className={s.loading}>Loading…</p>;

  return (
    <StoreProvider data={data}>
      <TooltipProvider>
        <Shell />
      </TooltipProvider>
    </StoreProvider>
  );
}

/* ---------- the lens: what is selected, and the four ways to look at it ---------- */
const VIEWS = [
  { mode: "machine", icon: "▶", name: "Time machine", ask: "Travel in time" },
  { mode: "timeline", icon: "☰", name: "Timeline", ask: "When did they live?" },
  { mode: "tree", icon: "✺", name: "Family tree", ask: "How are they related?" },
  { mode: "guide", icon: "◎", name: "Field guide", ask: "What lived where?" },
] as const;

/** The selection, followed across views. */
function useFollowed() {
  const { data, state } = useStore();
  const fam = state.selected ? data.families.find((f) => f.family === state.selected) : undefined;
  const g = fam && state.genus ? data.genera[fam.family]?.genera.find((x) => x.genus === state.genus) : undefined;
  return { fam, g };
}

function Following() {
  const { dispatch } = useStore();
  const { fam, g } = useFollowed();
  const sil = g?.phylopic?.svg ?? fam?.phylopic?.svg;
  return (
    <div className={s.following} aria-live="polite">
      {fam ? (
        <>
          <span className={s.followLabel}>Following</span>
          <span className={s.chip}>
            {sil && <i className={s.chipSil} style={{ ["--src" as string]: `url("${silhouetteUrl(sil)}")` }} />}
            {g ? <i>{g.genus}</i> : fam.family}
            <button onClick={() => dispatch({ type: "select", family: null })} aria-label="Stop following" title="Stop following (Esc)">✕</button>
          </span>
          <span className={s.followHint}>in every view</span>
        </>
      ) : <span className={s.followHint}>Pick a dinosaur in any view: it follows you to the others</span>}
    </div>
  );
}

/** One page: the cover on top, then a chapter per deep dive. Going to a view scrolls to it. */
const CHAPTER_ID: Record<(typeof VIEWS)[number]["mode"], string> = { machine: "top", timeline: "ch-when", tree: "ch-relatives", guide: "ch-where" };
function goToView(mode: (typeof VIEWS)[number]["mode"], focus = false) {
  const el = document.getElementById(CHAPTER_ID[mode]);
  if (!el) return;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  if (focus) el.focus({ preventScroll: true });
}

function Views() {
  const { state, dispatch } = useStore();
  const button = (v: (typeof VIEWS)[number]) => (
    <button key={v.mode} aria-current={state.mode === v.mode} onClick={() => { dispatch({ type: "mode", mode: v.mode }); goToView(v.mode); }}
      title={`${v.ask} · key ${VIEWS.indexOf(v) + 1}`} aria-keyshortcuts={String(VIEWS.indexOf(v) + 1)}>
      <span className={s.viewIcon} aria-hidden>{v.icon}</span>{v.name}
      <kbd className={s.viewKey} aria-hidden>{VIEWS.indexOf(v) + 1}</kbd>
    </button>
  );
  // the story first; the three deep dives grouped after it
  return (
    <nav className={s.views} aria-label="Views">
      {button(VIEWS[0])}
      <div className={s.dive} role="group" aria-label="Deep dive">
        <span className={s.diveLabel} aria-hidden>Deep dive</span>
        {VIEWS.slice(1).map(button)}
      </div>
    </nav>
  );
}


/** The page: the cover (dark, one screen tall), then the chapters (light) with the profile beside them. */
function Shell() {
  const { dispatch } = useStore();
  const [about, setAbout] = useState(false); // the title opens a compact "about"
  const start = () => { dispatch({ type: "mode", mode: "machine" }); dispatch({ type: "time", t: 252 }); goToView("machine"); }; // back to the cover, at the start
  return (
    <div>
      {/* the cover: dark, the first screen; the page turns light where it ends (a clean edge, no gradient) */}
      <div id="top" tabIndex={-1} className={`theme-dark ${s.coverBand}`}>
        <Header onAbout={() => setAbout(true)} />
        <div className={s.coverMain}>
          <Suspense fallback={<p className={s.loading}>Loading the Earth…</p>}><Cover /></Suspense>
        </div>
      </div>
      <Layout />
      {/* credits, always there and quiet, in the gutter under the views */}
      <footer className={s.footer}>
        By <a href="https://veronicadeleonh.de/" target="_blank" rel="noopener">Verónica De León Hernández</a>
        <span className={s.footSep}>·</span>
        <span>
          Data: <a href="https://paleobiodb.org" target="_blank" rel="noopener">Paleobiology Database</a>,
          <a href="https://gwsdoc.gplates.org" target="_blank" rel="noopener"> PALEOMAP (Scotese)</a>,
          <a href="https://www.phylopic.org" target="_blank" rel="noopener"> PhyloPic</a>,
          <a href="https://www.wikipedia.org" target="_blank" rel="noopener"> Wikipedia</a>
        </span>
      </footer>
      {about && <About onClose={() => setAbout(false)} onReplay={() => { setAbout(false); start(); }} />}
    </div>
  );
}


/** The chapters, one under the other; the profile opens as a column on the right (a bottom sheet on phones) when something is followed. */
function Layout() {
  const { data, state, dispatch } = useStore();
  const selected = state.selected != null;
  const open = selected; // beside the chapters; the cover keeps its own small card
  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") dispatch({ type: "select", family: null }); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, dispatch]);
  // 1–4 switch views from anywhere (not while typing), and the focus goes to the start of the new view,
  // so the next Tab is inside it instead of back at the top of a long panel
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement;
      if (el.closest?.("input, textarea, select, [contenteditable]")) return;
      const v = VIEWS[Number(e.key) - 1];
      if (!v || !/^[1-4]$/.test(e.key)) return;
      e.preventDefault();
      dispatch({ type: "mode", mode: v.mode });
      goToView(v.mode, true); // focus moves to the chapter, so the next Tab is inside it
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dispatch]);
  // the profile can be folded to a thin rail (to give the view room) and unfolded again; a new selection unfolds it
  const [folded, setFolded] = useState(false);
  useEffect(() => setFolded(false), [state.selected, state.genus]);
  const fam = state.selected ? data.families.find((f) => f.family === state.selected) : undefined;
  const sil = (state.genus && data.genera[state.selected ?? ""]?.genera.find((g) => g.genus === state.genus)?.phylopic?.svg) || fam?.phylopic?.svg;
  return (
    // id + tabIndex: the target of the "Skip to" link (focus lands here, the next Tab enters the view)
    <main id="content" tabIndex={-1} className={`${s.layout} ${open ? (folded ? s.withRail : s.withPanel) : ""}`}>
      <div className={s.chapters}>
        <Chapter id="ch-when" title="When did they live?"><TimelineCard /></Chapter>
        <Chapter id="ch-relatives" title="How are they related?" tall><TreeCard /></Chapter>
        <Chapter id="ch-where" title="What lived where?" tall><FieldGuide /></Chapter>
      </div>
      {open && folded && (
        <div className={`${s.rail} segmented vertical`}>
          <button className={s.railOpen} onClick={() => setFolded(false)} aria-label="Show the profile" title="Show the profile">
            <span className={s.railChev}>‹</span>
            {sil && <i className={s.railSil} style={{ ["--src" as string]: `url("${silhouetteUrl(sil)}")` }} />}
            <span className={s.railName}>{state.genus ? <i>{state.genus}</i> : state.selected}</span>
          </button>
          <button className={s.railClose} onClick={() => dispatch({ type: "select", family: null })} aria-label="Clear the selection" title="Clear the selection">✕</button>
        </div>
      )}
      {open && !folded && (
        <div className={s.panelCol}>
          <button className={s.fold} onClick={() => setFolded(true)} aria-label="Hide the profile" title="Hide the profile">›</button>
          <aside className={s.panel}><FamilyPanel /></aside>
        </div>
      )}
    </main>
  );
}

/** A chapter of the deep dive: a labelled section (screen readers can jump between them), focusable as a skip target. */
function Chapter({ id, title, tall, children }: { id: string; title: string; tall?: boolean; children: ReactNode }) {
  return (
    <section id={id} tabIndex={-1} aria-labelledby={`${id}-h`} className={s.chapter}>
      <h2 id={`${id}-h`} className={s.chapterTitle}>{title}</h2>
      {/* the tree and the map are drawn to the size of their box: give them a screen's worth of height */}
      <div className={tall ? s.chapterTall : undefined}>{children}</div>
    </section>
  );
}

function Header({ onAbout }: { onAbout: () => void }) {
  const { data, state } = useStore();
  const period = data.periods.find((p) => state.t <= p.start && state.t >= p.end);
  // a grid, so the right side lines up with the left: brand / following, time / views, keys / (nothing)
  return (
    <header className={s.top}>
      {/* the first stop for the keyboard: straight to the view, past the header (WCAG 2.4.1) */}
      <a className="skip" href="#ch-when" onClick={(e) => { e.preventDefault(); goToView("timeline", true); }}>
        Skip to the chapters
      </a>
      <p className={s.eyebrow}><button className={s.home} onClick={onAbout} title="About Deep Lineages">🦕 <b>Deep Lineages</b></button><span className={s.tagline}> · dinosaur families of the Mesozoic</span></p>
      <Following />
      <h1>{fMa(state.t)} Ma {period && <span className={s.period}>· {period.name}</span>}</h1>
      <Views />
      {/* the row is always there (empty in the views without keys), so the header keeps its height in every view */}
      <p className={s.hint}>
        {<>Scroll the timeline or use <kbd>←</kbd> <kbd>→</kbd> to travel · click a dinosaur or a dot on the globe · <kbd>Esc</kbd> closes it</>}
      </p>
    </header>
  );
}
