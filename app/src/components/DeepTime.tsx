/* PROTOTYPE (branch proto/deep-time-scroll): time as depth, read as a column of rock. The page is the column: one
   band per epoch, 252 Ma at the top and the asteroid at the bottom, so scrolling down moves forward in time.
   Each family is a vertical thread through the bands it lived in, thicker where its fossils are many. A line marks
   "now"; a small globe beside it shows the continents and the fossils of that moment.
   Lazy-loaded at /#deep-time, so three.js never weighs on the main app. */
import { area, curveBasis } from "d3";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Globe, { type GlobeMethods } from "react-globe.gl";
import { MeshBasicMaterial } from "three";
import { DIET, GROUPS, TIME, dietOf, groupOf } from "../constants";
import { loadData, loadSnapshot, type Snapshot } from "../data";
import { fMa, famRecord } from "../format";
import { durationOf, reducedMotion, useLatest, useWidth } from "../hooks";
import { CHAPTERS, chapterAt } from "../story";
import type { AppData, Family } from "../types";
import s from "./DeepTime.module.css";

const NOW = 0.4;          // where "now" sits, as a share of the window's height
const BIN = 2;            // Myr per step of a thread's thickness
const FOSSIL_WINDOW = 5;
const MYR_PER_SEC = 6;
const PAUSE_MS = 4200;

type Shape = (x: number, maxW: number, y: (ma: number) => number) => string;
const maxBinOf = (lanes: { bins: { n: number }[] }[]) => Math.max(1, ...lanes.flatMap((l) => l.bins.map((b) => b.n)));
const periodToken = (name: string) => (name.includes("Triassic") ? "tri" : name.includes("Jurassic") ? "jur" : "cre");
const shade = (name: string) => (name.startsWith("Early") ? 1 : name.startsWith("Middle") ? 2 : 3);

/** A CSS token resolved to rgb(), for three.js. */
function tokenColor(name: string) {
  const el = document.createElement("span");
  el.style.color = `var(${name})`;
  document.body.appendChild(el);
  const c = getComputedStyle(el).color;
  el.remove();
  return c;
}

export function DeepTime() {
  const [data, setData] = useState<AppData | null>(null);
  useEffect(() => { loadData().then(setData); }, []);
  return data ? <Column data={data} /> : <p className={s.loading}>Loading the layers…</p>;
}

function Column({ data }: { data: AppData }) {
  const col = useRef<HTMLDivElement>(null);
  const W = useWidth(col, 900);
  const narrow = W < 560;
  const PX = narrow ? 22 : 30;                    // pixels per million years
  // room above 252 Ma: for the first families' names, and so the page opens with 252 on the "now" line
  const TOP = Math.max(150, innerHeight * NOW);
  const y = (ma: number) => TOP + (TIME[0] - ma) * PX;
  const H = y(TIME[1]);
  const gutter = narrow ? 44 : 96;
  // below 860px the globe and story shrink to a small card in the corner (see the CSS)
  const compact = innerWidth <= 860;

  /* ---------- time comes from the scroll: the moment under the "now" line ---------- */
  const [t, setT] = useState<number>(TIME[0]);
  const top = useRef(0);
  useLayoutEffect(() => {
    const read = () => {
      const el = col.current;
      if (!el) return;
      top.current = el.getBoundingClientRect().top + scrollY;
      const at = scrollY + innerHeight * NOW - top.current;
      setT(Math.min(TIME[0], Math.max(TIME[1], TIME[0] - (at - TOP) / PX)));
    };
    read();
    addEventListener("scroll", read, { passive: true });
    addEventListener("resize", read);
    return () => { removeEventListener("scroll", read); removeEventListener("resize", read); };
  }, [PX, TOP]);
  /** The scroll position that puts a moment on the "now" line. */
  const scrollFor = (ma: number) => top.current + y(ma) - innerHeight * NOW;
  const go = (ma: number) => scrollTo({ top: scrollFor(ma), behavior: reducedMotion() ? "auto" : "smooth" });

  /* ---------- the families: three groups of columns, each thread thicker where its fossils are many ---------- */
  const lanes = useMemo(() => {
    const out: { f: Family; g: number; bins: { ma: number; n: number }[]; shape: Shape | null }[] = [];
    GROUPS.forEach((g, gi) => {
      data.families.filter((f) => groupOf(f)?.key === g.key)
        .sort((a, b) => b.range_ma[0] - a.range_ma[0] || b.range_ma[1] - a.range_ma[1])
        .forEach((f) => {
          const n = new Map<number, number>();
          for (const fo of data.fossils) if (fo.family === f.family) {
            const b = Math.floor(fo.mid / BIN) * BIN;
            n.set(b, (n.get(b) ?? 0) + 1);
          }
          out.push({ f, g: gi, bins: [...n].map(([ma, n]) => ({ ma, n })), shape: null });
        });
    });
    // each thread's outline: from its first to its last fossil, as wide as the fossils in each 2 Myr (thin where none)
    const mb = maxBinOf(out);
    for (const l of out) {
      if (!l.bins.length) continue;
      const n = new Map(l.bins.map((b) => [b.ma, b.n]));
      const hi = Math.max(...l.bins.map((b) => b.ma)), lo = Math.min(...l.bins.map((b) => b.ma));
      const steps: { ma: number; n: number }[] = [{ ma: hi + BIN, n: 0 }];
      for (let m = hi; m >= lo; m -= BIN) steps.push({ ma: m + BIN / 2, n: n.get(m) ?? 0 });
      steps.push({ ma: lo, n: 0 });
      l.shape = (x, maxW, yOf) => {
        const w = (k: number) => (k ? 3 + (maxW - 3) * Math.sqrt(k / mb) : 1.5) / 2;
        return area<{ ma: number; n: number }>().curve(curveBasis)
          .y((d) => yOf(d.ma)).x0((d) => x - w(d.n)).x1((d) => x + w(d.n))(steps) ?? "";
      };
    }
    return out;
  }, [data]);
  const GAP = narrow ? 8 : 20;
  const laneW = Math.max(9, (W - gutter - GAP * (GROUPS.length - 1)) / lanes.length);
  const xOf = (i: number) => gutter + i * laneW + lanes[i].g * GAP + laneW / 2;
  const groupSpan = GROUPS.map((_, gi) => {
    const idx = lanes.map((l, i) => (l.g === gi ? i : -1)).filter((i) => i >= 0);
    return { x0: xOf(idx[0]) - laneW / 2, x1: xOf(idx[idx.length - 1]) + laneW / 2 };
  });

  const alive = (f: Family) => f.range_ma[0] >= t && f.range_ma[1] <= t;
  const nAlive = lanes.filter((l) => alive(l.f)).length;
  const chapter = chapterAt(t);
  const epoch = data.periods.find((p) => p.start >= t && p.end <= t)?.name ?? "";
  const end = t <= TIME[1] + 0.5;
  const ma = fMa(Math.round(t));
  const ticks = Array.from({ length: 19 }, (_, i) => 250 - i * 10).filter((m) => m >= TIME[1]);

  /* ---------- playback: scrolls the page, 6 Myr a second, a pause at each chapter ---------- */
  const [playing, setPlaying] = useState(false);
  const latest = useLatest({ t });
  const hold = useRef(0);
  useEffect(() => {
    if (!playing) return;
    let raf = 0, last = performance.now(), pos = latest.current.t;
    const step = (now: number) => {
      const dt = Math.min(100, now - last);
      last = now;
      if (now >= hold.current) {
        let next = pos - (dt / 1000) * MYR_PER_SEC;
        const ch = CHAPTERS.find((c) => c.t < pos - 1e-6 && c.t >= next);
        if (ch) { next = ch.t; hold.current = now + PAUSE_MS; }
        if (next <= TIME[1]) { next = TIME[1]; setPlaying(false); }
        pos = next;
        scrollTo({ top: scrollFor(next), behavior: "auto" });
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    // any scroll by hand (wheel, touch, keys) stops it
    const stop = () => setPlaying(false);
    addEventListener("wheel", stop, { passive: true });
    addEventListener("touchmove", stop, { passive: true });
    return () => { cancelAnimationFrame(raf); removeEventListener("wheel", stop); removeEventListener("touchmove", stop); };
  }, [playing]); // eslint-disable-line react-hooks/exhaustive-deps
  const play = () => {
    if (!playing && end) scrollTo({ top: scrollFor(TIME[0]) });
    hold.current = 0;
    setPlaying(!playing);
  };

  const label = `A column of rock from 252 million years ago (top) to the asteroid 66 million years ago (bottom), `
    + `one band per epoch. ${lanes.length} dinosaur families are vertical threads through the epochs they lived in, `
    + `thicker where more fossils were found. Now at ${ma} million years ago (${epoch}): ${nAlive} families alive.`;

  return (
    <div className={s.page}>
      <header className={s.head}>
        <a className={s.back} href="#">← Back to the app</a>
        <h1 className={s.title}>Deep Lineages <span>· deep time prototype</span></h1>
      </header>

      <div className={s.layout}>
        <div className={s.column} ref={col} style={{ height: H }}>
          {/* lineage names over their columns, staying at the top of the window */}
          <div className={s.groups} aria-hidden="true">
            {GROUPS.map((g, gi) => (
              <span key={g.key} style={{ left: groupSpan[gi].x0, width: groupSpan[gi].x1 - groupSpan[gi].x0 }}>
                {narrow ? g.label.slice(0, 5) + "." : g.label}
              </span>
            ))}
          </div>
          {/* the bands: one per epoch, its name staying in view while you are inside it */}
          {data.periods.map((p) => (
            <div key={p.name} className={`${s.band} ${s[periodToken(p.name)]} ${s[`shade${shade(p.name)}`]}`}
              style={{ top: y(p.start), height: (p.start - p.end) * PX }}>
              <span className={s.bandName}>{narrow ? p.name.replace(/ (Triassic|Jurassic|Cretaceous)/, (m) => ` ${m.trim().slice(0, 3)}.`) : p.name}</span>
            </div>
          ))}
          <div className={s.kpg} style={{ top: H }}><span>66 Ma · the asteroid</span></div>

          <svg className={s.svg} width={W} height={H} role="img" aria-label={label}>
            {/* Ma ticks in the gutter */}
            {ticks.map((m) => (
              <g key={m} className={s.tick}>
                <line x1={gutter - 8} x2={gutter - 2} y1={y(m)} y2={y(m)} />
                <text x={gutter - 10} y={y(m)} dy=".32em" textAnchor="end">{m}</text>
              </g>
            ))}
            {/* chapter marks */}
            {CHAPTERS.map((c) => (
              <line key={c.t} className={s.chapterMark} x1={gutter} x2={W} y1={y(c.t)} y2={y(c.t)} />
            ))}
            {/* the threads */}
            {lanes.map((l, i) => {
              const x = xOf(i), d = dietOf(l.f), on = alive(l.f);
              const [a, b] = l.f.range_ma, all = famRecord(l.f);
              const maxW = Math.min(laneW - 2, narrow ? 10 : 22);
              return (
                <g key={l.f.family} className={on ? s.alive : s.thread} style={{ color: d.color }}>
                  <title>{`${l.f.family} · ${d.label} · ${fMa(a)}–${fMa(b)} Ma`}</title>
                  {/* the full record, faint */}
                  <line x1={x} x2={x} y1={y(all[0])} y2={y(all[1])} className={s.faint} />
                  {/* the main range */}
                  <line x1={x} x2={x} y1={y(a)} y2={y(b)} className={s.core} />
                  {/* thickness: fossils per 2 Myr, as one smooth shape */}
                  {l.shape && <path d={l.shape(x, maxW, y)} style={{ fill: d.fill, stroke: d.color }} className={s.bin} />}
                  <text className={s.famName} transform={`translate(${x + 3.5}, ${y(all[0]) - 6}) rotate(-90)`}>{l.f.family}</text>
                </g>
              );
            })}
          </svg>

          {/* now: stays at the same height of the window while the column scrolls under it */}
          <div className={s.nowTrack} style={{ top: TOP, height: H - TOP }}>
            <div className={s.now} style={{ top: `${NOW * 100}vh` }}>
              <span className={s.nowLabel}>{ma} Ma</span>
              {/* the families alive now, named right under the line */}
              {lanes.map((l, i) => alive(l.f) && (
                <span key={l.f.family} className={s.nowFam} style={{ left: xOf(i) }} aria-hidden="true">{l.f.family}</span>
              ))}
            </div>
          </div>
        </div>

        <aside className={s.aside}>
          <div className={s.sticky}>
            <MiniGlobe data={data} t={t} size={compact ? 120 : 300} />
            <div className={s.story} aria-live="polite">
              <p className={s.clock}>{ma} <span>Ma</span></p>
              <p className={s.epochNow}>{epoch}</p>
              <h2>{end ? "The asteroid" : chapter.title}</h2>
              {!compact && <p>{end ? "A thin layer of iridium-rich clay closes the column: none of these threads go on above it (only the birds, not shown here)." : chapter.text}</p>}
              <p className={s.count}>{nAlive} of {lanes.length} families alive</p>
            </div>
            <ul className={s.legend} aria-label="Thread colors: diet">
              {(["herbivore", "carnivore", "none"] as const).map((k) => (
                <li key={k}><span className={`${s.sw} swatch-${DIET[k].key}`} />{k === "none" ? "Omnivore / no data" : DIET[k].label}</li>
              ))}
            </ul>
          </div>
        </aside>
      </div>

      <div className={s.controls}>
        <button type="button" className={s.play} onClick={play} aria-label={playing ? "Pause" : "Play"}>
          <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
            {playing ? <path d="M4 3h3.5v12H4zM10.5 3H14v12h-3.5z" /> : <path d="M5 2.5v13l11-6.5z" />}
          </svg>
        </button>
        <p className={s.hint}>Scroll down to move forward in time</p>
        <nav aria-label="Chapters" className={s.chapters}>
          {CHAPTERS.map((c) => (
            <button key={c.t} type="button" aria-current={c === chapter ? "step" : undefined}
              onClick={() => { setPlaying(false); go(c.t); }} title={c.title}>
              {fMa(c.t)}
            </button>
          ))}
        </nav>
      </div>
    </div>
  );
}

/* ---------- the small globe: continents of the moment, its fossils as dots ---------- */
function MiniGlobe({ data, t, size }: { data: AppData; t: number; size: number }) {
  const globe = useRef<GlobeMethods | undefined>(undefined);
  const colors = useMemo(() => ({
    ocean: tokenColor("--ocean"), land: tokenColor("--land"), surface: tokenColor("--surface"),
    herb: tokenColor("--diet-herb"), carn: tokenColor("--diet-carn"), other: tokenColor("--diet-other"),
  }), []);
  const oceanMat = useMemo(() => new MeshBasicMaterial({ color: colors.ocean }), [colors.ocean]);

  const tKey = Math.round(t);
  const snapT = data.nearestSnap(tKey);
  const [snaps, setSnaps] = useState<Record<number, Snapshot>>({});
  useEffect(() => {
    const want = new Set([snapT, data.nearestSnap(tKey - FOSSIL_WINDOW), data.nearestSnap(tKey + FOSSIL_WINDOW)]);
    for (const x of want) if (!snaps[x]) loadSnapshot(x, data.paleo).then((sn) => setSnaps((p) => (p[x] ? p : { ...p, [x]: sn })));
  }, [snapT, tKey, data, snaps]);
  const [land, setLand] = useState<object[]>([]);
  useEffect(() => { const c = snaps[snapT]?.coast; if (c) setLand(c.features); }, [snaps, snapT]);

  const famOf = useMemo(() => new Map(data.families.map((f) => [f.family, f])), [data.families]);
  const dots = useMemo(() => {
    const out: { lat: number; lng: number; c: string }[] = [];
    for (const fo of data.fossils) {
      if (Math.abs(fo.mid - tKey) >= FOSSIL_WINDOW) continue;
      const xy = snaps[fo.snap]?.locs?.[fo.loc] ?? fo.pbdb;
      if (!xy) continue;
      const f = fo.family ? famOf.get(fo.family) : undefined;
      out.push({ lng: xy[0], lat: xy[1], c: colors[f ? dietOf(f).key : "other"] });
    }
    return out;
  }, [data.fossils, snaps, famOf, tKey, colors]);

  // turn toward this chapter's fossils, once per chapter (a jump when motion is reduced)
  const chapter = chapterAt(t);
  const turned = useRef<unknown>(null);
  useEffect(() => {
    if (turned.current === chapter || !globe.current || !dots.length) return;
    const ev = chapter.events?.[0];
    let x = 0, yy = 0, z = 0;
    for (const d of dots) {
      const la = (d.lat * Math.PI) / 180, lo = (d.lng * Math.PI) / 180;
      x += Math.cos(la) * Math.cos(lo); yy += Math.cos(la) * Math.sin(lo); z += Math.sin(la);
    }
    const to = ev ? { lat: ev.lat, lng: ev.lon } : { lat: (Math.atan2(z, Math.hypot(x, yy)) * 180) / Math.PI, lng: (Math.atan2(yy, x) * 180) / Math.PI };
    turned.current = chapter;
    globe.current.pointOfView({ ...to, altitude: 2.4 }, reducedMotion() ? 0 : durationOf("--dur-long"));
  }, [chapter, dots]);
  const onReady = () => {
    const c = globe.current?.controls() as { autoRotate: boolean; enableZoom: boolean } | undefined;
    if (c) { c.autoRotate = false; c.enableZoom = false; } // the wheel scrolls the page, not the globe
  };

  return (
    <div className={s.globe} style={{ width: size, height: size }} role="img"
      aria-label={`The world ${fMa(tKey)} million years ago: continents in their position then and ${dots.length} fossils from around that time.`}>
      <Globe
        ref={globe} width={size} height={size}
        backgroundColor="rgba(0,0,0,0)" globeMaterial={oceanMat} showAtmosphere={false} animateIn={false}
        onGlobeReady={onReady}
        polygonsData={land} polygonCapColor={() => colors.land} polygonSideColor={() => colors.land}
        polygonStrokeColor={() => false} polygonAltitude={0.004} polygonCapCurvatureResolution={8} polygonsTransitionDuration={0}
        pointsData={dots} pointLat="lat" pointLng="lng" pointColor={(d) => (d as { c: string }).c}
        pointAltitude={0.012} pointRadius={size < 200 ? 1.1 : 0.7} pointsMerge pointsTransitionDuration={0}
      />
    </div>
  );
}
