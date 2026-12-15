import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { TIME } from "../constants";
import { silhouetteUrl } from "../data";
import { fMa } from "../format";
import { useWidth } from "../hooks";
import { useStore, type State } from "../state";
import type { Interval } from "../types";
import s from "./ChapterBar.module.css";

export interface ChapterLink { id: string; label: string; mode: State["mode"] }

const periodFill = (name: string) => name.includes("Triassic") ? "var(--period-tri)" : name.includes("Jurassic") ? "var(--period-jur)" : "var(--period-cre)";
const short = (name: string) => name.replace("Middle", "Mid").replace("Triassic", "Tri.").replace("Jurassic", "Jur.").replace("Cretaceous", "Cret.");

/** The bar under the cover, sticky while the chapters scroll: who you follow, when you are (a period line you can drag),
    a search, and the chapters' index, which marks the one on screen. */
export function ChapterBar({ chapters, onGo }: { chapters: ChapterLink[]; onGo: (mode: State["mode"]) => void }) {
  const { data, state, dispatch } = useStore();
  const bar = useRef<HTMLDivElement>(null);
  // the bar's height, for everything that must sit under it (the sticky profile, where a chapter lands when you jump to it)
  useEffect(() => {
    const el = bar.current;
    if (!el) return;
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty("--bar-h", `${el.offsetHeight}px`));
    ro.observe(el);
    return () => { ro.disconnect(); document.documentElement.style.removeProperty("--bar-h"); };
  }, []);

  // scrollspy: the chapter in the middle of the screen is the current one (and the URL's view)
  const [current, setCurrent] = useState<string | null>(null);
  useEffect(() => {
    const els = ["top", ...chapters.map((c) => c.id)].map((id) => document.getElementById(id)).filter((e): e is HTMLElement => !!e);
    const io = new IntersectionObserver((entries) => {
      const hit = entries.find((e) => e.isIntersecting);
      if (hit) setCurrent(hit.target.id);
    }, { rootMargin: "-45% 0px -50% 0px" });
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, [chapters]);
  useEffect(() => {
    const mode = current === "top" ? "machine" : chapters.find((c) => c.id === current)?.mode;
    if (mode && mode !== state.mode) dispatch({ type: "mode", mode });
  }, [current]); // eslint-disable-line react-hooks/exhaustive-deps -- only when the chapter on screen changes

  const fam = state.selected ? data.families.find((f) => f.family === state.selected) : undefined;
  const g = fam && state.genus ? data.genera[fam.family]?.genera.find((x) => x.genus === state.genus) : undefined;
  const sil = g?.phylopic?.svg ?? fam?.phylopic?.svg;
  const period = data.periods.find((p) => state.t <= p.start && state.t >= p.end);

  return (
    <div ref={bar} className={s.bar}>
      <div className={s.id} aria-live="polite">
        {fam ? <>
          {sil && <i className={s.sil} style={{ ["--src" as string]: `url("${silhouetteUrl(sil)}")` }} aria-hidden />}
          <b>{g ? <i>{g.genus}</i> : fam.family}</b>
        </> : <span className={s.none}>No dinosaur followed</span>}
      </div>
      <span className={s.t} aria-hidden>{fMa(Math.round(state.t))} Ma</span>
      <PeriodLine t={state.t} label={period?.name ?? ""} onT={(t) => dispatch({ type: "time", t })} periods={data.periods} />
      <Find />
      <nav className={s.index} aria-label="Chapters">
        {chapters.map((c) => (
          <a key={c.id} href={`#${c.id}`} aria-current={current === c.id ? "location" : undefined}
            onClick={(e) => { e.preventDefault(); onGo(c.mode); }}>{c.label}</a>
        ))}
      </nav>
    </div>
  );
}

/** The periods in a line, and where you are on it: a slider (drag it, or ← → one Myr, Shift ten, Home/End the ends). */
function PeriodLine({ t, label, onT, periods }: { t: number; label: string; onT: (t: number) => void; periods: Interval[] }) {
  const box = useRef<HTMLDivElement>(null);
  const W = useWidth(box, 360);
  const x = (m: number) => ((TIME[0] - m) / (TIME[0] - TIME[1])) * W;
  const fromX = (px: number) => TIME[0] - (px / W) * (TIME[0] - TIME[1]);
  const go = (e: PointerEvent<HTMLDivElement>) => onT(fromX(e.clientX - e.currentTarget.getBoundingClientRect().left));
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 10 : 1;
    const to = { ArrowLeft: t + step, ArrowDown: t + step, ArrowRight: t - step, ArrowUp: t - step, PageUp: t + 10, PageDown: t - 10, Home: TIME[0], End: TIME[1] }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    onT(Math.round(to));
  };
  return (
    <div ref={box} className={s.line} tabIndex={0} role="slider" aria-label="Time"
      aria-valuemin={-TIME[0]} aria-valuemax={-TIME[1]} aria-valuenow={-Math.round(t)}
      aria-valuetext={`${fMa(Math.round(t))} million years ago, ${label}`}
      onKeyDown={onKey}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); go(e); }}
      onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) go(e); }}>
      <svg width={W} height={26} aria-hidden>
        {periods.map((p) => {
          const a = x(p.start), w = Math.max(0, x(p.end) - a - 1);
          return (
            <g key={p.name}>
              <rect x={a} y={0} width={w} height={26} fill={periodFill(p.name)} />
              {w > 46 && <text x={a + 4} y={17} className={p.name.includes("Triassic") ? s.labelDark : s.label}>{short(p.name)}</text>}
            </g>
          );
        })}
      </svg>
      <span className={s.now} style={{ left: x(t) }} aria-hidden />
    </div>
  );
}

/** Find a family or a genus by name, and follow it. */
function Find() {
  const { data, dispatch } = useStore();
  const id = useId();
  const [q, setQ] = useState("");
  const onChange = (v: string) => {
    setQ(v);
    const name = v.trim().toLowerCase();
    const fam = data.families.find((f) => f.family.toLowerCase() === name);
    if (fam) { dispatch({ type: "select", family: fam.family }); setQ(""); return; }
    for (const [family, gs] of Object.entries(data.genera)) {
      const g = gs.genera.find((x) => x.genus.toLowerCase() === name);
      if (g) { dispatch({ type: "genus", family, genus: g.genus }); setQ(""); return; }
    }
  };
  return (
    <div className={s.find}>
      <label htmlFor={`${id}-q`} className="sr-only">Find a dinosaur or family</label>
      <input id={`${id}-q`} type="search" list={`${id}-names`} placeholder="Find a dinosaur or family" value={q} onChange={(e) => onChange(e.target.value)} />
      <datalist id={`${id}-names`}>
        {data.families.map((f) => <option key={f.family} value={f.family} />)}
        {Object.values(data.genera).flatMap((gs) => gs.genera.map((g) => <option key={g.genus} value={g.genus} />))}
      </datalist>
    </div>
  );
}
