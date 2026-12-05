/* PROTOTYPE (branch proto/deep-time): time as depth. A core of rock with one layer per epoch (Early Triassic …
   Late Cretaceous), each family a vertical thread through the layers it lived in, its fossils as grains on the
   thread. You go down through time from 252 to 66 Ma, where the asteroid closes the column.
   Three sectors, one per lineage (theropods, sauropodomorphs, ornithischians). Drag to turn the core, scroll or
   use the controls to move in time. Lazy-loaded at /#deep-time, so three.js never weighs on the main app. */
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { DIET, GROUPS, TIME, dietOf, groupOf } from "../constants";
import { loadData } from "../data";
import { fMa } from "../format";
import { durationOf, reducedMotion, useLatest, useSize } from "../hooks";
import { CHAPTERS, chapterAt } from "../story";
import type { AppData, Family } from "../types";
import s from "./DeepTime.module.css";

const K = 0.6;           // scene units per million years
const R = 10;            // the core's radius
const MYR_PER_SEC = 6;
const PAUSE_MS = 4200;
/** Depth of a moment: 252 Ma at the top, 66 Ma at the bottom (you descend toward the asteroid).
 *  Real rock has the oldest layers at the bottom: use (TIME[1] - ma) * K to climb instead. */
const yOf = (ma: number) => (ma - TIME[0]) * K;

function tokenColor(name: string) {
  const el = document.createElement("span");
  el.style.color = `var(${name})`;
  document.body.appendChild(el);
  const c = getComputedStyle(el).color;
  el.remove();
  return new THREE.Color(c);
}
const periodToken = (name: string) => (name.includes("Triassic") ? "--period-tri" : name.includes("Jurassic") ? "--period-jur" : "--period-cre");

interface Thread { f: Family; x: number; z: number; mesh: THREE.Mesh }

export function DeepTime() {
  const [data, setData] = useState<AppData | null>(null);
  useEffect(() => { loadData().then(setData); }, []);
  return data ? <Core data={data} /> : <p className={s.loading}>Loading the layers…</p>;
}

function Core({ data }: { data: AppData }) {
  const wrap = useRef<HTMLDivElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const [W, H] = useSize(wrap, [1000, 700]);
  const [t, setT] = useState(TIME[0]);
  const [az, setAz] = useState(0.6);
  const [playing, setPlaying] = useState(false);
  const latest = useLatest({ t });
  const reduce = reducedMotion();

  /* ---------- the scene, built once ---------- */
  const scene = useMemo(() => {
    const sc = new THREE.Scene();
    const c = (n: string) => tokenColor(n);
    const herb = c("--diet-herb"), carn = c("--diet-carn"), other = c("--diet-other");
    const dietColor = (f: Family) => ({ herb, carn, other })[dietOf(f).key];
    sc.background = c("--surface");

    // the strata: a translucent wall per epoch, darker as time goes on within each period, with a line at each boundary
    const line = c("--gray-500");
    for (const p of data.periods) {
      const h = (p.start - p.end) * K;
      const col = c(periodToken(p.name)).lerp(new THREE.Color("#fff"), p.name.startsWith("Early") ? 0.45 : p.name.startsWith("Middle") ? 0.25 : 0.05);
      const wall = new THREE.Mesh(
        new THREE.CylinderGeometry(R, R, h, 96, 1, true),
        new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false }),
      );
      wall.position.y = (yOf(p.start) + yOf(p.end)) / 2;
      sc.add(wall);
      const ring = new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints(Array.from({ length: 97 }, (_, i) => new THREE.Vector3(R * Math.cos((i / 96) * Math.PI * 2), 0, R * Math.sin((i / 96) * Math.PI * 2)))),
        new THREE.LineBasicMaterial({ color: line, transparent: true, opacity: 0.6 }),
      );
      ring.position.y = yOf(p.start);
      sc.add(ring);
    }

    // the K–Pg boundary: the layer the asteroid left, closing the column
    const kpg = new THREE.Mesh(new THREE.CylinderGeometry(R * 1.04, R * 1.04, 0.5, 96), new THREE.MeshBasicMaterial({ color: c("--cursor") }));
    kpg.position.y = yOf(TIME[1]) - 0.25;
    sc.add(kpg);

    // the threads: three sectors, one per lineage; inside each, families by first appearance
    const threads: Thread[] = [];
    GROUPS.forEach((g, gi) => {
      const fams = data.families.filter((f) => groupOf(f)?.key === g.key).sort((a, b) => b.range_ma[0] - a.range_ma[0]);
      fams.forEach((f, i) => {
        const a = ((gi + (i + 0.5) / fams.length) / GROUPS.length) * Math.PI * 2;
        const r = R * (i % 2 ? 0.55 : 0.78);
        const [from, to] = f.range_ma;
        const h = Math.max(0.4, (from - to) * K);
        const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, h, 8), new THREE.MeshBasicMaterial({ color: dietColor(f), transparent: true }));
        mesh.position.set(r * Math.cos(a), (yOf(from) + yOf(to)) / 2, r * Math.sin(a));
        sc.add(mesh);
        threads.push({ f, x: mesh.position.x, z: mesh.position.z, mesh });
      });
    });

    // the fossils: one grain each, at its age, scattered around its family's thread
    const byFam = new Map(threads.map((th) => [th.f.family, th]));
    const pos: number[] = [], cols: number[] = [];
    let seed = 1;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (const fo of data.fossils) {
      const th = fo.family ? byFam.get(fo.family) : undefined;
      if (!th) continue;
      const a = rnd() * Math.PI * 2, d = 0.3 + rnd() * 0.5;
      pos.push(th.x + d * Math.cos(a), yOf(fo.mid), th.z + d * Math.sin(a));
      const col = dietColor(th.f);
      cols.push(col.r, col.g, col.b);
    }
    const grains = new THREE.Points(
      new THREE.BufferGeometry()
        .setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
        .setAttribute("color", new THREE.Float32BufferAttribute(cols, 3)),
      new THREE.PointsMaterial({ size: 0.18, vertexColors: true, transparent: true, opacity: 0.55 }),
    );
    sc.add(grains);

    // now: a disc at the current depth
    const now = new THREE.Mesh(
      new THREE.RingGeometry(R * 1.01, R * 1.06, 96).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: c("--cursor"), side: THREE.DoubleSide }),
    );
    sc.add(now);
    const plane = new THREE.Mesh(
      new THREE.CircleGeometry(R, 96).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: c("--cursor"), transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false }),
    );
    sc.add(plane);

    return { sc, threads, now, plane };
  }, [data]);

  /* ---------- renderer and camera ---------- */
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gl = useRef<{ renderer: THREE.WebGLRenderer; camera: THREE.PerspectiveCamera } | null>(null);
  useEffect(() => {
    const renderer = new THREE.WebGLRenderer({ canvas: canvasRef.current!, antialias: true });
    renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    gl.current = { renderer, camera: new THREE.PerspectiveCamera(32, 1, 0.1, 1000) };
    return () => { renderer.dispose(); gl.current = null; };
  }, []);

  /* which families are alive now */
  const alive = useMemo(() => scene.threads.filter(({ f }) => f.range_ma[0] >= t && f.range_ma[1] <= t), [scene, t]);

  /* draw: on every change of time, angle or size (no loop running in the background) */
  useEffect(() => {
    const g = gl.current;
    if (!g) return;
    const { renderer, camera } = g;
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    // a little further on narrow screens, so the whole core fits across
    const wide = W >= 700;
    const D = R * (wide ? 4.6 : 5.6), y = yOf(t);
    camera.position.set(D * Math.sin(az), y + D * 0.24, D * Math.cos(az));
    camera.lookAt(0, y - 3, 0);
    // on wide screens the core sits right of center, clear of the story card
    if (wide) camera.setViewOffset(W, H, -Math.min(200, W * 0.16), 0, W, H); else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    scene.now.position.y = y;
    scene.plane.position.y = y;
    const on = new Set(alive);
    for (const th of scene.threads) (th.mesh.material as THREE.MeshBasicMaterial).opacity = on.has(th) ? 1 : 0.3;
    renderer.render(scene.sc, camera);

    // HTML labels follow their 3D points: the families alive now, and the epochs at the core's edge
    const box = labels.current;
    if (!box) return;
    const place = (el: HTMLElement, v: THREE.Vector3) => {
      const p = v.clone().project(camera);
      const vis = p.z < 1 && Math.abs(p.x) < 1.1 && Math.abs(p.y) < 1.1;
      el.style.display = vis ? "" : "none";
      el.style.transform = `translate(${((p.x + 1) / 2) * W}px, ${((1 - p.y) / 2) * H}px)`;
    };
    box.querySelectorAll<HTMLElement>("[data-fam]").forEach((el) => {
      const th = scene.threads.find((x) => x.f.family === el.dataset.fam);
      if (th) place(el, new THREE.Vector3(th.x, y + 0.6, th.z));
    });
    // epochs: on the side of the core facing left on screen
    const side = new THREE.Vector3(-Math.cos(az), 0, Math.sin(az)).multiplyScalar(R * 1.15);
    box.querySelectorAll<HTMLElement>("[data-period]").forEach((el) => {
      const p = data.periods.find((x) => x.name === el.dataset.period)!;
      place(el, new THREE.Vector3(side.x, (yOf(p.start) + yOf(p.end)) / 2, side.z));
    });
  }, [scene, t, az, W, H, alive, data.periods]);

  /* ---------- input: drag turns the core, the wheel moves through time ---------- */
  const drag = useRef<{ x: number; az: number } | null>(null);
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    setPlaying(false);
    setT((v) => Math.min(TIME[0], Math.max(TIME[1], v - e.deltaY * 0.05)));
  };
  useEffect(() => {
    const el = canvasRef.current!;
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- playback, as in the time machine ---------- */
  const hold = useRef(0);
  useEffect(() => {
    if (!playing) return;
    let raf = 0, last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(100, now - last);
      last = now;
      if (now >= hold.current) {
        const { t } = latest.current;
        let next = t - (dt / 1000) * MYR_PER_SEC;
        const ch = CHAPTERS.find((c) => c.t < t - 1e-6 && c.t >= next);
        if (ch) { next = ch.t; hold.current = now + PAUSE_MS; }
        if (next <= TIME[1]) { next = TIME[1]; setPlaying(false); }
        setT(next);
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, latest]);
  const play = () => {
    if (!playing && t <= TIME[1] + 0.05) setT(TIME[0]);
    hold.current = 0;
    setPlaying(!playing);
  };

  const ma = fMa(Math.round(t));
  const chapter = chapterAt(t);
  const epoch = data.periods.find((p) => p.start >= t && p.end <= t)?.name ?? "";
  const end = t <= TIME[1] + 0.5;
  const label = `A core of rock cut through time, now at ${ma} million years ago (${epoch}). `
    + `${alive.length} of ${scene.threads.length} families are alive: ${alive.map((x) => x.f.family).join(", ") || "none"}.`;

  return (
    <div className={s.page}>
      <header className={s.head}>
        <a className={s.back} href="#">← Back to the app</a>
        <h1 className={s.title}>Deep Lineages <span>· deep time prototype</span></h1>
      </header>

      <div className={s.stage}>
        <div className={s.canvasWrap} ref={wrap}>
          <canvas
            ref={canvasRef} className={s.canvas} role="img" aria-label={label}
            onPointerDown={(e) => { drag.current = { x: e.clientX, az }; e.currentTarget.setPointerCapture(e.pointerId); }}
            onPointerMove={(e) => { if (drag.current) setAz(drag.current.az - (e.clientX - drag.current.x) * 0.008); }}
            onPointerUp={() => { drag.current = null; }}
          />
          <div className={s.labels} ref={labels} aria-hidden="true">
            {alive.map(({ f }) => <span key={f.family} data-fam={f.family} className={s.fam}>{f.family}</span>)}
            {data.periods.map((p) => <span key={p.name} data-period={p.name} className={s.epoch}>{p.name}</span>)}
          </div>
          {end && <div className={`${s.impact} ${reduce ? "" : s.flash}`} style={{ animationDuration: `${durationOf("--dur-long")}ms` }} />}
        </div>

        <section className={s.story} aria-live="polite">
          <p className={s.clock}>{ma} <span>Ma</span></p>
          <p className={s.epochNow}>{epoch}</p>
          <h2>{end ? "The asteroid" : chapter.title}</h2>
          <p>{end ? "A thin layer of iridium-rich clay closes the column: above it, none of these threads go on (except the birds, which are not shown here)." : chapter.text}</p>
          <p className={s.count}>{alive.length} of {scene.threads.length} families alive · drag to turn; scroll or use the slider to move in time</p>
        </section>

        <ul className={s.legend} aria-label="Thread colors: diet">
          {(["herbivore", "carnivore", "none"] as const).map((k) => (
            <li key={k}><span className={`${s.sw} swatch-${DIET[k].key}`} />{k === "none" ? "Omnivore / no data" : DIET[k].label}</li>
          ))}
        </ul>
      </div>

      <div className={s.controls}>
        <button type="button" className={s.play} onClick={play} aria-label={playing ? "Pause" : "Play"}>
          <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
            {playing ? <path d="M4 3h3.5v12H4zM10.5 3H14v12h-3.5z" /> : <path d="M5 2.5v13l11-6.5z" />}
          </svg>
        </button>
        <label className={s.slider}>
          <span className="sr-only">Time</span>
          <input
            type="range" min={-TIME[0]} max={-TIME[1]} step={1} value={-Math.round(t)}
            aria-valuetext={`${ma} million years ago, ${epoch}`}
            onChange={(e) => { setPlaying(false); setT(-Number(e.target.value)); }}
          />
        </label>
        <label className={s.turn}>
          <span>Turn</span>
          <input type="range" min={-314} max={314} step={1} value={Math.round(((((az + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) - Math.PI) * 100)}
            aria-valuetext={`${Math.round((az * 180) / Math.PI) % 360} degrees`}
            onChange={(e) => setAz(Number(e.target.value) / 100)} />
        </label>
        <nav aria-label="Chapters" className={s.chapters}>
          {CHAPTERS.map((c) => (
            <button key={c.t} type="button" aria-current={c === chapter ? "step" : undefined}
              onClick={() => { setPlaying(false); setT(c.t); }} title={c.title}>
              {fMa(c.t)}
            </button>
          ))}
        </nav>
      </div>
    </div>
  );
}
