/* The cover: the Earth in the middle of the screen, a timeline along the bottom that marks where the fossil record
   is, and the dinosaurs of each moment above it. Moving through time redraws the continents and lights up that
   moment's fossils; clicking a dinosaur opens its card, where you can browse to the others of that moment or dive
   into the other views. Time and the chosen dinosaur live in the app's store, so they follow you to every view.
   Lazy-loaded by the app, so three.js only arrives with the cover. */
import { area, curveMonotoneX, max, scaleSqrt } from "d3";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent as ReactMouseEvent } from "react";
import Globe, { type GlobeMethods } from "react-globe.gl";
import { MeshBasicMaterial } from "three";
import { TIME, dietOf } from "../constants";
import { loadSnapshot, silhouetteUrl, type Snapshot } from "../data";
import { fMa, fNum } from "../format";
import { durationOf, reducedMotion, useSize } from "../hooks";
import type { AppData, Family, Genus } from "../types";
import { useStore } from "../state";
import s from "./Cover.module.css";

const FOSSIL_WINDOW = 5;
const PX = 24;              // timeline pixels per million years: the whole Mesozoic is ~4,500px wide, scrolled sideways
const REC_H = 84;           // the fossil record's height
const BAND_H = 30;          // the periods' band, under it
const TRACK_H = REC_H + BAND_H + 18; // and the Ma ticks under that

const periodToken = (name: string) => (name.includes("Triassic") ? "tri" : name.includes("Jurassic") ? "jur" : "cre");

/** A CSS token resolved to rgb(), for three.js (read on <body>, outside the dark page: the light map colors). */
function tokenColor(name: string) {
  const el = document.createElement("span");
  el.style.color = `var(${name})`;
  document.body.appendChild(el);
  const c = getComputedStyle(el).color;
  el.remove();
  return c;
}

/** A genus with what the cover needs: its family, and a silhouette (its own, or the family's shown fainter). */
interface Dino { g: Genus; f: Family; svg: string | null; own: boolean }

export function Cover() {
  const { data, state, dispatch } = useStore();
  const t = state.t;
  const setT = (v: number) => dispatch({ type: "time", t: v });

  /* every genus, with its family */
  const dinos = useMemo<Dino[]>(() => data.families.flatMap((f) =>
    (data.genera[f.family]?.genera ?? []).map((g) => ({
      g, f, svg: g.phylopic?.svg ?? f.phylopic?.svg ?? null, own: !!g.phylopic?.svg,
    }))), [data]);
  /* who is around now: the genera whose record spans this moment, the best known first */
  const tKey = Math.round(t * 2) / 2;
  const around = useMemo(() => dinos.filter(({ g }) => g.range_ma[0] >= tKey && g.range_ma[1] <= tKey)
    .sort((a, b) => b.g.n - a.g.n), [dinos, tKey]);

  /* ---------- the card: the followed genus (chosen here or in any view), if it is one of ours ---------- */
  const picked = useMemo(() => (state.genus ? dinos.find((d) => d.g.genus === state.genus && d.f.family === state.selected) ?? null : null),
    [dinos, state.genus, state.selected]);
  const setPicked = (d: Dino | null) => dispatch(d ? { type: "genus", family: d.f.family, genus: d.g.genus } : { type: "select", family: null });
  const open = (d: Dino) => setPicked(d);
  const idx = picked ? around.findIndex((d) => d.g.genus === picked.g.genus) : -1;
  const browse = (step: number) => {
    if (!around.length) return;
    const i = idx < 0 ? 0 : (idx + step + around.length) % around.length;
    setPicked(around[i]);
  };

  const ma = fMa(Math.round(t));
  const epoch = data.periods.find((p) => p.start >= t && p.end <= t)?.name ?? "";
  const stage = useRef<HTMLDivElement>(null);
  const [SW, SH] = useSize(stage, [1200, 600]);
  const globeSize = Math.max(200, Math.min(SW - 32, SH - 16));

  return (
    <div className={s.cover} data-cover>
      <div className={s.stage} ref={stage}>
        <Stars />
        <CoverGlobe data={data} t={t} size={globeSize} picked={picked} dinos={dinos} onOpen={open} />

        {picked && (
          <Card d={picked} n={around.length} i={idx} onBrowse={browse} onClose={() => setPicked(null)}
            onDive={() => dispatch({ type: "mode", mode: "guide" })} />
        )}
      </div>

      {/* the dinosaurs of this moment: pick one */}
      <section className={s.who} aria-label={`Dinosaurs ${ma} million years ago`}>
        <p className={s.count} aria-live="polite">{around.length} dinosaur{around.length === 1 ? "" : "s"} on record at this moment</p>
        {around.length === 0
          ? <p className={s.none}>No dinosaur fossils from this moment yet. Move along the timeline.</p>
          : (
            <ul className={s.row}>
              {around.map((d) => (
                <li key={d.g.genus}>
                  <button type="button" className={s.dino} aria-pressed={picked?.g.genus === d.g.genus} onClick={() => open(d)}>
                    <Sil d={d} className={s.dinoSil} />
                    <span>{d.g.genus}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
      </section>

      <Track data={data} t={t} onChange={setT} epoch={epoch} />
    </div>
  );
}

/* ---------- the timeline: a strip wider than the screen, scrolled sideways under a fixed "now" line in the middle.
   Above, where the fossil record is (fossils per million years); below, the periods and a tick every 10 Myr. ---------- */
function Track({ data, t, onChange, epoch }: { data: AppData; t: number; onChange: (t: number) => void; epoch: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [VW] = useSize(box, [1200, TRACK_H]);
  const pad = VW / 2;                                   // so 252 and 66 can both reach the middle
  const W = (TIME[0] - TIME[1]) * PX;
  const x = (ma: number) => pad + (TIME[0] - ma) * PX;
  // fossils per million years
  const counts = useMemo(() => {
    const n = new Map<number, number>();
    for (const fo of data.fossils) { const m = Math.round(fo.mid); n.set(m, (n.get(m) ?? 0) + 1); }
    return Array.from({ length: TIME[0] - TIME[1] + 1 }, (_, i) => ({ ma: TIME[0] - i, n: n.get(TIME[0] - i) ?? 0 }));
  }, [data.fossils]);
  // square root: the few richest beds (Hell Creek, Morrison) would flatten everything else
  const yv = scaleSqrt().domain([0, max(counts, (c) => c.n) ?? 1]).range([REC_H, 8]);
  const path = area<{ ma: number; n: number }>().x((c) => x(c.ma)).y0(REC_H).y1((c) => yv(c.n)).curve(curveMonotoneX)(counts) ?? "";
  const ticks = Array.from({ length: 19 }, (_, i) => 250 - i * 10).filter((m) => m >= TIME[1]);

  /* the time is where the scroll is; on arrival, the strip scrolls to the time the app is at */
  useLayoutEffect(() => { const el = box.current; if (el) el.scrollLeft = (TIME[0] - t) * PX; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const onScroll = () => { const el = box.current; if (el) onChange(Math.max(TIME[1], Math.min(TIME[0], TIME[0] - el.scrollLeft / PX))); };
  const go = (ma: number) => { const el = box.current; if (el) el.scrollLeft = (TIME[0] - Math.max(TIME[1], Math.min(TIME[0], ma))) * PX; };
  // a vertical wheel (most mice) scrolls the strip sideways too
  useEffect(() => {
    const el = box.current!;
    const wheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);
  // dragging with the mouse scrolls it as a finger would
  const drag = useRef<{ x: number; left: number } | null>(null);
  // the keyboard: it is a slider (arrows 1 Myr, Page Up/Down 10, Home/End the ends)
  const onKey = (e: KeyboardEvent) => {
    const step = { ArrowRight: -1, ArrowUp: -1, ArrowLeft: 1, ArrowDown: 1, PageDown: -10, PageUp: 10 }[e.key];
    if (step) { e.preventDefault(); go(Math.round(t) + step); }
    if (e.key === "Home") { e.preventDefault(); go(TIME[0]); }
    if (e.key === "End") { e.preventDefault(); go(TIME[1]); }
  };

  return (
    <div className={s.trackWrap}>
      <div
        ref={box} className={s.track} onScroll={onScroll} onKeyDown={onKey} tabIndex={0}
        role="slider" aria-label="Time" aria-orientation="horizontal"
        aria-valuemin={-TIME[0]} aria-valuemax={-TIME[1]} aria-valuenow={-Math.round(t)}
        aria-valuetext={`${fMa(Math.round(t))} million years ago, ${epoch}`}
        onPointerDown={(e) => { if (e.pointerType === "mouse") { drag.current = { x: e.clientX, left: box.current!.scrollLeft }; e.currentTarget.setPointerCapture(e.pointerId); } }}
        onPointerMove={(e) => { if (drag.current) box.current!.scrollLeft = drag.current.left - (e.clientX - drag.current.x); }}
        onPointerUp={() => { drag.current = null; }}
      >
        <svg width={W + 2 * pad} height={TRACK_H} aria-hidden="true">
          {data.periods.map((p) => (
            <g key={p.name}>
              <rect x={x(p.start)} y={0} width={x(p.end) - x(p.start)} height={REC_H + BAND_H} className={`${s.periodBg} ${s[periodToken(p.name)]}`} />
              <rect x={x(p.start)} y={REC_H} width={x(p.end) - x(p.start) - 1} height={BAND_H} className={`${s.period} ${s[periodToken(p.name)]}`} />
              <text x={x(p.start) + 8} y={REC_H + BAND_H / 2} dy=".35em" className={s.periodName}>{p.name}</text>
            </g>
          ))}
          <path d={path} className={s.record} />
          {ticks.map((m) => (
            <g key={m} className={s.tick}>
              <line x1={x(m)} x2={x(m)} y1={REC_H + BAND_H} y2={REC_H + BAND_H + 5} />
              <text x={x(m)} y={TRACK_H - 2} textAnchor="middle">{m}</text>
            </g>
          ))}
          {/* the ends: the asteroid closes the record */}
          <line x1={x(TIME[1])} x2={x(TIME[1])} y1={0} y2={REC_H + BAND_H} className={s.kpg} />
          <text x={x(TIME[1]) + 8} y={16} className={s.edge}>The asteroid</text>
        </svg>
      </div>
      {/* now: fixed in the middle while the strip scrolls under it */}
      <div className={s.now} aria-hidden="true"><span>{fMa(Math.round(t))} Ma</span></div>
      <p className={s.trackHint} aria-hidden="true">← Scroll the timeline to travel in time →</p>
    </div>
  );
}

/* ---------- the card of one dinosaur ---------- */
function Card({ d, n, i, onBrowse, onClose, onDive }: { d: Dino; n: number; i: number; onBrowse: (step: number) => void; onClose: () => void; onDive: () => void }) {
  const head = useRef<HTMLHeadingElement>(null);
  // a new dinosaur moves the focus to its card, but only while you're on the cover: a pick made in the chapters below
  // (the bar's search, the timeline) keeps the focus there, and the page doesn't jump back up to the cover
  useEffect(() => {
    const at = document.activeElement;
    if (!at || at === document.body || at.closest("[data-cover]")) head.current?.focus({ preventScroll: true });
  }, [d.g.genus]); // eslint-disable-line react-hooks/exhaustive-deps -- the dinosaur, not the object (rebuilt every render)
  const diet = dietOf(d.f);
  const [a, b] = d.g.range_ma;
  const where = Object.entries(d.g.continents).sort((p, q) => q[1] - p[1]).map(([c]) => c).join(", ");
  const extract = d.g.wikipedia?.extract;
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") onClose();
    if (e.key === "ArrowRight") onBrowse(1);
    if (e.key === "ArrowLeft") onBrowse(-1);
  };
  return (
    <article className={s.card} aria-labelledby="dino-name" onKeyDown={onKey}>
      <button type="button" className={s.close} onClick={onClose} aria-label="Close">×</button>
      <Sil d={d} className={s.cardSil} />
      <h2 id="dino-name" ref={head} tabIndex={-1}>{d.g.genus}</h2>
      <p className={s.meta}>
        <span className={`swatch swatch-${diet.key}`} aria-hidden="true" /> {diet.label} · {d.f.family}
      </p>
      <dl className={s.facts}>
        <div><dt>Lived</dt><dd>{fMa(a)}–{fMa(b)} million years ago</dd></div>
        <div><dt>Fossils</dt><dd>{fNum(d.g.n)}{where && ` · ${where}`}</dd></div>
      </dl>
      {extract && <p className={s.extract}>{extract}</p>}
      {!d.own && <p className={s.silNote}>Silhouette of its family: there is none of {d.g.genus} itself.</p>}
      {/* the deep dive: the field guide, with this dinosaur still followed */}
      <button type="button" className={s.deeper} onClick={onDive}>Explore {d.g.genus} in depth →</button>
      {n > 1 && (
        <nav className={s.browse} aria-label="Other dinosaurs of this moment">
          <button type="button" onClick={() => onBrowse(-1)}>‹ Previous</button>
          <span>{i >= 0 ? `${i + 1} of ${n}` : `${n} at this moment`}</span>
          <button type="button" onClick={() => onBrowse(1)}>Next ›</button>
        </nav>
      )}
    </article>
  );
}

/** A genus's silhouette (its family's, fainter, when it has none of its own). Decorative: the name is next to it. */
function Sil({ d, className }: { d: Dino; className: string }) {
  return (
    <span aria-hidden="true" className={`${className} ${d.own ? "" : s.faint}`}
      style={d.svg ? { ["--src" as string]: `url("${silhouetteUrl(d.svg)}")` } : undefined} />
  );
}

/** A sky of small white dots behind the globe: drawn once, scattered by a fixed seed so they never jump. */
function Stars() {
  const stars = useMemo(() => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    return Array.from({ length: 160 }, () => ({ x: rnd() * 100, y: rnd() * 100, r: 0.4 + rnd() ** 3 * 1.2, o: 0.25 + rnd() * 0.55 }));
  }, []);
  return (
    <svg className={s.stars} aria-hidden="true">
      {stars.map((st, i) => <circle key={i} cx={`${st.x}%`} cy={`${st.y}%`} r={st.r} opacity={st.o} />)}
    </svg>
  );
}

/* ---------- the globe: continents of the moment, its fossils as dots, the chosen dinosaur's in amber ---------- */
function CoverGlobe({ data, t, size, picked, dinos, onOpen }: { data: AppData; t: number; size: number; picked: Dino | null; dinos: Dino[]; onOpen: (d: Dino) => void }) {
  const dinoOf = useMemo(() => new Map(dinos.map((d) => [d.g.genus, d])), [dinos]);
  // every genus with fossils, mapped to its family (some genera have fossils but are not in the family lists)
  const famOfGenus = useMemo(() => {
    const byName = new Map(data.families.map((f) => [f.family, f]));
    const m = new Map<string, Family>();
    for (const fo of data.fossils) { const f = fo.family ? byName.get(fo.family) : undefined; if (f && !m.has(fo.genus)) m.set(fo.genus, f); }
    return m;
  }, [data]);
  const globe = useRef<GlobeMethods | undefined>(undefined);
  const colors = useMemo(() => ({
    ocean: tokenColor("--ocean"), land: tokenColor("--land"), pick: tokenColor("--globe-pick"), edge: tokenColor("--stage-dark"),
    herb: tokenColor("--diet-herb"), carn: tokenColor("--diet-carn"), other: tokenColor("--diet-other"),
  }), []);
  const oceanMat = useMemo(() => new MeshBasicMaterial({ color: colors.ocean }), [colors.ocean]);

  const tKey = Math.round(t);
  const snapT = data.nearestSnap(tKey);
  const [snaps, setSnaps] = useState<Record<number, Snapshot>>({});
  const need = (x: number) => { if (!snaps[x]) loadSnapshot(x, data.paleo).then((sn) => setSnaps((p) => (p[x] ? p : { ...p, [x]: sn }))); };
  useEffect(() => {
    for (const x of new Set([snapT, data.nearestSnap(tKey - FOSSIL_WINDOW), data.nearestSnap(tKey + FOSSIL_WINDOW)])) need(x);
    // the next and previous continents, loaded ahead, so the swap at each 10-million-year step has no gap
    for (const x of [data.nearestSnap(tKey - 10), data.nearestSnap(tKey + 10)]) loadSnapshot(x, data.paleo);
  }, [snapT, tKey, data, snaps]); // eslint-disable-line react-hooks/exhaustive-deps
  // the chosen dinosaur's fossils sit on their own snapshots
  useEffect(() => {
    if (picked) for (const x of new Set(data.fossils.filter((fo) => fo.genus === picked.g.genus).map((fo) => fo.snap))) need(x);
  }, [picked, data, snaps]); // eslint-disable-line react-hooks/exhaustive-deps
  const [land, setLand] = useState<object[]>([]);
  useEffect(() => { const c = snaps[snapT]?.coast; if (c) setLand(c.features); }, [snaps, snapT]);

  const famOf = useMemo(() => new Map(data.families.map((f) => [f.family, f])), [data.families]);
  /* fossils gathered into 2.5° cells (about 250 km): one dot per cell, so neighbouring sites don't melt into a stain.
     Each dot is drawn twice: a dark disc a little bigger, then the color on top, which leaves a thin dark ring */
  type Dot = { lat: number; lng: number; n: number; c: string; kind: "edge" | "fill" | "pickEdge" | "pick"; genera: [string, number][] };
  const CELL = 2.5;
  const dots = useMemo<Dot[]>(() => {
    const cells = (keep: (fo: AppData["fossils"][number]) => boolean) => {
      const at = new Map<string, { lat: number; lng: number; n: number; d: Record<string, number>; g: Map<string, number> }>();
      for (const fo of data.fossils) {
        if (!keep(fo)) continue;
        const xy = snaps[fo.snap]?.locs?.[fo.loc] ?? fo.pbdb;
        if (!xy) continue;
        const f = fo.family ? famOf.get(fo.family) : undefined;
        const k = f ? dietOf(f).key : "other", key = `${Math.round(xy[0] / CELL)}:${Math.round(xy[1] / CELL)}`;
        const c = at.get(key) ?? { lng: 0, lat: 0, n: 0, d: {} as Record<string, number>, g: new Map<string, number>() };
        c.lng += xy[0]; c.lat += xy[1]; c.n++; c.d[k] = (c.d[k] ?? 0) + 1; c.g.set(fo.genus, (c.g.get(fo.genus) ?? 0) + 1);
        at.set(key, c);
      }
      return [...at.values()].map((c) => ({ ...c, lng: c.lng / c.n, lat: c.lat / c.n }));
    };
    const out: Dot[] = [];
    for (const c of cells((fo) => Math.abs(fo.mid - tKey) < FOSSIL_WINDOW)) {
      const genera = [...c.g].sort((a, b) => b[1] - a[1]);
      const col = colors[Object.entries(c.d).sort((a, b) => b[1] - a[1])[0][0] as "herb" | "carn" | "other"];
      out.push({ lat: c.lat, lng: c.lng, n: c.n, c: colors.edge, kind: "edge", genera }, { lat: c.lat, lng: c.lng, n: c.n, c: col, kind: "fill", genera });
    }
    // the chosen dinosaur, in amber: only its fossils from this moment, placed like all the others, so they drift with
    // the continents (fossils from other times sit on other maps; out of its time, it has no dots)
    if (picked) for (const c of cells((fo) => fo.genus === picked.g.genus && Math.abs(fo.mid - tKey) < FOSSIL_WINDOW)) {
      const genera: [string, number][] = [[picked.g.genus, c.n]];
      out.push({ lat: c.lat, lng: c.lng, n: c.n, c: colors.edge, kind: "pickEdge", genera }, { lat: c.lat, lng: c.lng, n: c.n, c: colors.pick, kind: "pick", genera });
    }
    return out;
  }, [data.fossils, snaps, famOf, tKey, colors, picked]);

  // choosing a dinosaur turns the globe toward its fossils (a jump when motion is reduced); time alone never moves the camera
  useEffect(() => {
    if (!picked || !globe.current) return;
    const mine = data.fossils.filter((fo) => fo.genus === picked.g.genus)
      .map((fo) => snaps[fo.snap]?.locs?.[fo.loc] ?? fo.pbdb).filter(Boolean) as [number, number][];
    if (!mine.length) return;
    let x = 0, y = 0, z = 0;
    for (const [lo, la] of mine) {
      const a = (la * Math.PI) / 180, o = (lo * Math.PI) / 180;
      x += Math.cos(a) * Math.cos(o); y += Math.cos(a) * Math.sin(o); z += Math.sin(a);
    }
    globe.current.pointOfView({ lat: (Math.atan2(z, Math.hypot(x, y)) * 180) / Math.PI, lng: (Math.atan2(y, x) * 180) / Math.PI },
      reducedMotion() ? 0 : durationOf("--dur-long"));
  }, [picked]); // eslint-disable-line react-hooks/exhaustive-deps
  const onReady = () => {
    const c = globe.current?.controls() as { autoRotate: boolean; enableZoom: boolean } | undefined;
    if (c) { c.autoRotate = false; c.enableZoom = false; }
    globe.current?.pointOfView({ lat: 15, lng: 10, altitude: 1.9 }, 0);
  };
  const nFossils = dots.filter((d) => d.kind === "fill").reduce((a, d) => a + d.n, 0);

  /* clicking a dot pins its list: the dinosaurs found there become buttons that open their card.
     A place with a single dinosaur that has a card opens it straight away */
  const wrap = useRef<HTMLDivElement>(null);
  // the globe redraws every frame (three.js): stop it while it's off screen, so the chapters below scroll smoothly
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) globe.current?.resumeAnimation(); else globe.current?.pauseAnimation(); });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const [pin, setPin] = useState<{ x: number; y: number; n: number; genera: [string, number][] } | null>(null);
  // our own hit test, on the screen position of each dot: sturdier than the library's click on such small targets
  const down = useRef<{ x: number; y: number } | null>(null);
  const onClick = (e: ReactMouseEvent) => {
    const g = globe.current, box = wrap.current?.getBoundingClientRect(), d0 = down.current;
    if (!g || !box || (d0 && Math.hypot(e.clientX - d0.x, e.clientY - d0.y) > 4)) return; // a drag that turned the globe
    if ((e.target as HTMLElement).closest(`.${s.pinned}`)) return;                            // inside the list itself
    const x = e.clientX - box.left, y = e.clientY - box.top;
    let best: Dot | null = null, bestD = 10;                                                   // within 10px of a dot
    for (const d of dots) {
      if (d.kind !== "fill" && d.kind !== "pick") continue;
      const p = g.getScreenCoords(d.lat, d.lng, 0.012);
      const dist = Math.hypot(p.x - x, p.y - y);
      if (dist < bestD || (dist <= bestD + 2 && d.kind === "pick")) { best = d; bestD = dist; }
    }
    if (!best) { setPin(null); return; }
    const only = best.genera.length === 1 ? dinoOf.get(best.genera[0][0]) : undefined;
    if (only) { setPin(null); onOpen(only); return; }
    setPin({ x, y, n: best.n, genera: best.genera });
  };
  useEffect(() => setPin(null), [tKey]); // moving in time: the pinned place may be gone
  return (
    <>
    <div className={s.globeWrap} ref={wrap} onPointerDown={(e) => { down.current = { x: e.clientX, y: e.clientY }; }} onClick={onClick}>
    <div className={s.globe} style={{ width: size, height: size }} role="img"
      aria-label={`The Earth ${fMa(tKey)} million years ago: continents in their position then and ${nFossils} fossils from around that time`
        + (picked ? `; ${picked.g.genus}'s fossils in amber.` : ".")}>
      <Globe
        ref={globe} width={size} height={size}
        backgroundColor="rgba(0,0,0,0)" globeMaterial={oceanMat} showAtmosphere atmosphereColor={colors.ocean} atmosphereAltitude={0.08}
        animateIn={false} onGlobeReady={onReady}
        polygonsData={land} polygonCapColor={() => colors.land} polygonSideColor={() => "rgba(0,0,0,0)"}
        polygonStrokeColor={() => false} polygonAltitude={0.01} polygonCapCurvatureResolution={4} polygonsTransitionDuration={0}
        /* fossils as flat dots lying on the ground, all one size: one dot per place with fossils (the chosen
           dinosaur's a little bigger, on top). Labels with no text are three-globe's flat circles */
        labelsData={dots} labelLat="lat" labelLng="lng" labelText={() => ""} labelSize={0}
        labelDotRadius={(d) => ({ edge: 0.78, fill: 0.6, pickEdge: 0.98, pick: 0.8 })[(d as Dot).kind]}
        labelColor={(d) => (d as Dot).c}
        labelAltitude={(d) => ({ edge: 0.011, fill: 0.012, pickEdge: 0.013, pick: 0.014 })[(d as Dot).kind]}
        labelResolution={3} labelsTransitionDuration={0}
        onLabelHover={(d) => { if (wrap.current) wrap.current.style.cursor = d ? "pointer" : ""; }}
      />
    </div>
    {pin && (
      <PinnedList pin={pin} dinoOf={dinoOf} famOfGenus={famOfGenus} max={size}
        onOpen={(d) => { setPin(null); onOpen(d); }} onClose={() => setPin(null)} />
    )}
    </div>
    {/* the key to the dots, in the very colors the globe uses */}
    <ul className={s.globeKey} aria-label="Dots on the globe">
      <li className={s.keyTitle}>Fossils from this moment (±{FOSSIL_WINDOW} million years)</li>
      {([["herb", "Herbivores"], ["carn", "Carnivores"], ["other", "Omnivores / no data"]] as const).map(([k, label]) => (
        <li key={k}><span className={s.keyDot} style={{ background: colors[k] }} />{label}</li>
      ))}
      {picked && <li><span className={`${s.keyDot} ${s.keyPick}`} style={{ background: colors.pick }} />{picked.g.genus}{!dots.some((d) => d.kind === "pick") && <span className={s.keyNote}> (no fossils at this moment)</span>}</li>}
    </ul>
    </>
  );
}

/** The list of a clicked place: every dinosaur found there, those with a card as buttons that open it. */
function PinnedList({ pin, dinoOf, famOfGenus, max, onOpen, onClose }: {
  pin: { x: number; y: number; n: number; genera: [string, number][] }; dinoOf: Map<string, Dino>; famOfGenus: Map<string, Family>;
  max: number; onOpen: (d: Dino) => void; onClose: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.querySelector<HTMLElement>("button")?.focus(); }, [pin]);
  const left = Math.min(pin.x + 12, max - 240), top = Math.min(pin.y + 12, max - 60);
  return (
    <div ref={box} className={s.pinned} style={{ left: Math.max(0, left), top }} role="dialog" aria-label={`${pin.n} fossils found here`}
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }}> {/* Esc closes the list, not the card behind it */}
      <div className={s.pinHead}>
        <p className={s.tipHead}>{pin.n} fossil{pin.n === 1 ? "" : "s"} here</p>
        <button type="button" className={s.pinClose} onClick={onClose} aria-label="Close">×</button>
      </div>
      <ul className={s.pinList}>
        {pin.genera.map(([g, k]) => {
          const d = dinoOf.get(g), fam = famOfGenus.get(g);
          const svg = d?.svg ?? fam?.phylopic?.svg ?? null, own = !!d?.own;
          const sil = <span aria-hidden="true" className={svg ? `${s.tipSil} ${own ? "" : s.faint}` : s.tipSilNone}
            style={svg ? { ["--src" as string]: `url("${silhouetteUrl(svg)}")` } : undefined} />;
          const body = <>{sil}<span className={s.tipName}>{g}</span><span className={s.tipN}>{k}</span></>;
          return (
            <li key={g}>
              {d ? <button type="button" className={s.pinRow} onClick={() => onOpen(d)}>{body}</button>
                : <span className={`${s.pinRow} ${s.pinRowOff}`} title="Not one of the families in this app: no card">{body}</span>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
