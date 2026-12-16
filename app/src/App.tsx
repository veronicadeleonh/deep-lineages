import { lazy, Suspense, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { ChapterBar, type ChapterLink } from "./components/ChapterBar";
import { FamilyPanel } from "./components/FamilyPanel";
import { When } from "./components/When";
import { Relatives } from "./components/Relatives";
import { FieldGuide } from "./components/FieldGuide";
import { TooltipProvider } from "./components/Tooltip";
import { About } from "./components/About";
import { loadData, silhouetteUrl } from "./data";
import { fMa } from "./format";
import { relativesLine, whenLine, whereLine } from "./headlines";
import { FreezeStore, StoreProvider, useStore } from "./state";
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


/** One page: the cover on top, then a chapter per deep dive. Going to a view scrolls to it. */
const CHAPTER_ID: Record<(typeof VIEWS)[number]["mode"], string> = { machine: "top", timeline: "ch-when", tree: "ch-relatives", guide: "ch-where" };
const CHAPTERS: ChapterLink[] = [
  { id: "ch-when", label: "When", mode: "timeline" },
  { id: "ch-relatives", label: "Relatives", mode: "tree" },
  { id: "ch-where", label: "Where", mode: "guide" },
];
function goToView(mode: (typeof VIEWS)[number]["mode"], focus = false) {
  const el = document.getElementById(CHAPTER_ID[mode]);
  if (!el) return;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  if (focus) el.focus({ preventScroll: true });
}

/** The page: the cover (dark, one screen tall), then the chapters (light) with the profile beside them. */
function Shell() {
  const { state, dispatch } = useStore();
  const [about, setAbout] = useState(false); // the title opens a compact "about"
  // the profile can be folded to a thin rail (to give the chapters room) and unfolded again; a new selection unfolds it
  const [folded, setFolded] = useState(false);
  useEffect(() => setFolded(false), [state.selected, state.genus]);
  const open = state.selected != null;
  const start = () => { dispatch({ type: "mode", mode: "machine" }); dispatch({ type: "time", t: 252 }); goToView("machine"); }; // back to the cover, at the start
  return (
    // one page in two columns: the cover, the bar and the chapters on the left; the profile on the right, beside all of them
    <div className={`${s.page} ${open ? (folded ? s.withRail : s.withPanel) : ""}`}>
      {/* the cover: dark, the first screen; the page turns light where it ends (a clean edge, no gradient) */}
      <div id="top" tabIndex={-1} className={`theme-dark ${s.coverBand}`}>
        <Header onAbout={() => setAbout(true)} />
        <div className={s.coverMain}>
          <OnScreen target="top">{(on) => <FreezeStore frozen={!on}><Suspense fallback={<p className={s.loading}>Loading the Earth…</p>}><Cover /></Suspense></FreezeStore>}</OnScreen>
        </div>
      </div>
      <ChapterBar chapters={CHAPTERS} onGo={(mode) => goToView(mode, true)} />
      <Layout />
      {open && <Profile folded={folded} setFolded={setFolded} />}
      {/* credits, always there and quiet, in the corner */}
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
  const { fam, g } = useFollowed();
  return (
    // id + tabIndex: the target of the "Skip to" link (focus lands here, the next Tab enters the view)
    <main id="content" tabIndex={-1} className={s.layout}>
      <div className={s.chapters}>
        <Chapter id="ch-when" title={fam ? `When did ${g ? "it" : "they"} live?` : "When did they live?"} line={whenLine(data, fam, g)}><When /></Chapter>
        <Chapter id="ch-relatives" title={fam ? "Who are its relatives?" : "How are they related?"} line={relativesLine(data, fam, g)}
          hint={`Every genus, from Dinosauria at the centre out through its groups and family${fam ? `; the way to ${g?.genus ?? fam.family} is in amber` : ""}. Click a lineage, a family${fam ? " or a group on the amber way" : ""} to go in, the names above the circle to go back out. Click a genus to follow it.`}><Relatives /></Chapter>
        <Chapter id="ch-where" title={fam ? "Where was it found?" : "What lived where?"} line={whereLine(fam, g)} tall><FieldGuide /></Chapter>
      </div>
    </main>
  );
}

/** The profile of the followed animal, on the right beside the cover and the chapters (a bottom sheet on phones);
    it folds to a thin rail to give the chapters room. */
function Profile({ folded, setFolded }: { folded: boolean; setFolded: (f: boolean) => void }) {
  const { data, state, dispatch } = useStore();
  const { fam } = useFollowed();
  const sil = (state.genus && data.genera[state.selected ?? ""]?.genera.find((g) => g.genus === state.genus)?.phylopic?.svg) || fam?.phylopic?.svg;
  return folded ? (
    <div className={`${s.rail} segmented vertical`}>
      <button className={s.railOpen} onClick={() => setFolded(false)} aria-label="Show the profile" title="Show the profile">
        <span className={s.railChev}>‹</span>
        {sil && <i className={s.railSil} style={{ ["--src" as string]: `url("${silhouetteUrl(sil)}")` }} />}
        <span className={s.railName}>{state.genus ? <i>{state.genus}</i> : state.selected}</span>
      </button>
      <button className={s.railClose} onClick={() => dispatch({ type: "select", family: null })} aria-label="Clear the selection" title="Clear the selection">✕</button>
    </div>
  ) : (
    <div className={s.panelCol}>
      <button className={s.fold} onClick={() => setFolded(true)} aria-label="Hide the profile" title="Hide the profile">›</button>
      <aside className={s.panel}><FamilyPanel /></aside>
    </div>
  );
}

/** A chapter of the deep dive: a labelled section (screen readers can jump between them), focusable as a skip target. */
function Chapter({ id, title, line, hint, tall, scroll, children }: { id: string; title: string; line: string; hint?: string; tall?: boolean; scroll?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const on = useOnScreen(ref);
  return (
    <section ref={ref} id={id} tabIndex={-1} aria-labelledby={`${id}-h`} className={s.chapter}>
      {/* the question, small in amber, then the answer for the dinosaur you follow, large (both are the heading) */}
      <h2 id={`${id}-h`} className={s.chapterTitle}>
        <span className={s.chapterAsk}>{title}</span>
        <span className={s.chapterLine}>{line}</span>
      </h2>
      {/* how to read and use the chapter, under its title */}
      {hint && <p className={s.chapterHint}>{hint}</p>}
      {/* every chapter is a screen tall; the tree and the map are drawn to that size, the timeline scrolls inside it */}
      <div className={`${tall ? s.chapterTall : ""} ${scroll ? s.chapterScroll : ""}`}><FreezeStore frozen={!on}>{children}</FreezeStore></div>
    </section>
  );
}

/** True while the element is on screen (a chapter catches up in one render as it scrolls in). */
function useOnScreen(ref: RefObject<HTMLElement | null>) {
  const [on, setOn] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setOn(e.isIntersecting), { rootMargin: "0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [ref]);
  return on;
}
/** The same, for an element found by id (the cover band, which isn't a component of its own). */
function OnScreen({ target, children }: { target: string; children: (on: boolean) => ReactNode }) {
  const ref = useRef<HTMLElement | null>(null);
  useEffect(() => { ref.current = document.getElementById(target); }, [target]);
  const on = useOnScreen(ref);
  return <>{children(on)}</>;
}

function Header({ onAbout }: { onAbout: () => void }) {
  const { data, state } = useStore();
  const period = data.periods.find((p) => state.t <= p.start && state.t >= p.end);
  // a grid: brand, time, then the cover's hint
  return (
    <header className={s.top}>
      {/* the first stop for the keyboard: straight to the view, past the header (WCAG 2.4.1) */}
      <a className="skip" href="#ch-when" onClick={(e) => { e.preventDefault(); goToView("timeline", true); }}>
        Skip to the chapters
      </a>
      <p className={s.eyebrow}><button className={s.home} onClick={onAbout} title="About Deep Lineages">🦕 <b>Deep Lineages</b></button><span className={s.tagline}> · dinosaur families of the Mesozoic</span></p>
      <h1>{fMa(state.t)} Ma {period && <span className={s.period}>· {period.name}</span>}</h1>
      {/* the row is always there (empty in the views without keys), so the header keeps its height in every view */}
      <p className={s.hint}>
        {<>Scroll the timeline or use <kbd>←</kbd> <kbd>→</kbd> to travel · click a dinosaur or a dot on the globe · <kbd>Esc</kbd> closes it</>}
      </p>
    </header>
  );
}
