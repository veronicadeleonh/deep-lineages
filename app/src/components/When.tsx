import { useMemo, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { area, curveStepAfter, max, scaleLinear } from "d3";
import { EXTINCTIONS, GROUPS, dietOf, groupOf } from "../constants";
import { silhouetteUrl } from "../data";
import { fMa, fNum, fRange } from "../format";
import { useWidth } from "../hooks";
import { useStore } from "../state";
import type { Family, Genus, LineageKey, Range } from "../types";
import { useTooltip } from "./Tooltip";
import s from "./When.module.css";

/* When did it live: the genera on record (drag it to move in time), the periods in violet and their stages (click one to
   zoom into it), then every family by lineage. Only the followed animal's lineage is open; the others fold into one line.
   The followed family sits on a soft amber ground with its genera, so it's clear which family holds them. */

const FULL: Range = [252, 66];
const periodFill = (name: string) => name.includes("Triassic") ? "var(--period-tri)" : name.includes("Jurassic") ? "var(--period-jur)" : "var(--period-cre)";
const short = (name: string) => name.replace("Middle", "Mid").replace("Triassic", "Tri.").replace("Jurassic", "Jur.").replace("Cretaceous", "Cret.");
const CH = 70, BH = 20, SH = 16; // deck: genera chart, periods, stages

export function When() {
  const { data, state, dispatch } = useStore();
  const tip = useTooltip();
  const deckRef = useRef<HTMLDivElement>(null);
  const W = useWidth(deckRef, 600); // the time axis' width (the right column)
  const [dom, setDom] = useState<Range>(FULL);
  const [zoomName, setZoomName] = useState<string | null>(null);
  const [openLin, setOpenLin] = useState<Set<LineageKey>>(new Set());
  const t = state.t;

  const fam = state.selected ? data.families.find((f) => f.family === state.selected) : undefined;
  const followedLin = fam ? groupOf(fam)?.key : undefined;
  const x = useMemo(() => scaleLinear().domain(dom).range([0, W]), [dom, W]);
  const pct = (m: number) => ((dom[0] - m) / (dom[0] - dom[1])) * 100;
  const over = (r: Range) => r[0] > dom[1] && r[1] < dom[0];
  const zoomTo = (a: number, b: number, name: string | null) => { tip.hide(); setDom([Math.min(252, a), Math.max(66, b)]); setZoomName(name); };
  const zoomed = dom[0] - dom[1] < FULL[0] - FULL[1] - 0.1;

  // ---------- the deck ----------
  const y = useMemo(() => scaleLinear().domain([0, max(data.diversity, (d) => d.genera) ?? 1]).range([CH, 6]), [data.diversity]);
  const divPath = useMemo(() => {
    const pts = data.diversity.filter((d) => d.ma <= dom[0] + 1 && d.ma >= dom[1] - 1).sort((a, b) => b.ma - a.ma);
    return area<{ ma: number; genera: number }>().curve(curveStepAfter).x((d) => x(d.ma)).y0(CH).y1((d) => y(d.genera))(pts) ?? "";
  }, [data.diversity, dom, x, y]);
  const nowN = data.diversity.find((d) => d.ma === Math.round(t))?.genera ?? 0;
  const inView = t <= dom[0] && t >= dom[1];
  const drag = (e: PointerEvent<SVGRectElement>) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    dispatch({ type: "time", t: Math.round(x.invert(px) * 10) / 10 });
  };
  const timeTip = (name: string, a: number, b: number) => <><b>{name}</b><br /><span>{fRange([a, b])} · {fMa(Math.round((a - b) * 10) / 10)} million years</span><br /><span>Click to zoom in</span></>;
  const deckH = CH + 4 + BH + SH + 20;

  // ---------- the rows ----------
  const famTip = (f: Family) => (
    <>{f.phylopic?.svg && <img className="sil" src={silhouetteUrl(f.phylopic.svg)} alt="" />}
      <b>{f.family}</b><br /><span>Fossil record {fRange(f.range_ma)}</span><br />
      <span>{fNum(data.genera[f.family]?.genera.length ?? f.n_genera)} genera · {dietOf(f).label.toLowerCase()}</span><br />
      <span>{f.family === state.selected ? "You're following it" : "Click to follow it"}</span></>
  );
  const genTip = (f: Family, g: Genus) => (
    <>{(g.phylopic?.svg ?? f.phylopic?.svg) && <img className="sil" src={silhouetteUrl((g.phylopic?.svg ?? f.phylopic?.svg)!)} alt="" style={g.phylopic ? undefined : { opacity: .45 }} />}
      <b><i>{g.genus}</i></b><br /><span>{fRange(g.range_ma)} · {fNum(g.n)} fossil{g.n === 1 ? "" : "s"}</span><br />
      <span>{f.family} · {dietOf(f).label.toLowerCase()}{g.phylopic ? "" : " · silhouette of its family"}</span><br />
      <span>{g.genus === state.genus ? "You're following it" : "Click to follow it"}</span></>
  );
  const bar = (r: Range, style: CSSProperties, className: string) => over(r) ? (
    <span className={className} style={{ left: `${Math.max(0, pct(r[0]))}%`, width: `${Math.max(0.4, Math.min(100, pct(r[1])) - Math.max(0, pct(r[0])))}%`, ...style }} />
  ) : null;
  const sil = (svg: string | null | undefined, faint = false) => svg ? <i className={`${s.sil} ${faint ? s.faint : ""}`} style={{ ["--src" as string]: `url("${silhouetteUrl(svg)}")` }} aria-hidden /> : <i className={s.sil} aria-hidden />;
  const rowProps = (label: string, content: ReactNode, onClick: () => void) => ({
    onClick: () => { tip.hide(); onClick(); },
    onPointerMove: (e: PointerEvent) => tip.show(content, e), onPointerLeave: () => tip.hide(),
    "aria-label": label,
  });

  const lineages = GROUPS.map((gr) => {
    const fams = data.families.filter((f) => groupOf(f)?.key === gr.key).sort((a, b) => b.range_ma[0] - a.range_ma[0]);
    const mine = gr.key === followedLin;
    const folded = !!fam && !mine && !openLin.has(gr.key);
    const toggle = () => setOpenLin((o) => { const n = new Set(o); if (n.has(gr.key)) n.delete(gr.key); else n.add(gr.key); return n; });
    const shown = fams.filter((f) => over(f.range_ma) || f.family === state.selected);
    return (
      <div key={gr.key} className={s.lineage}>
        {mine ? <h3 className={`${s.linTitle} ${s.linMine}`}>{gr.label}</h3> : (
          <h3 className={s.linTitle}>
            <button aria-expanded={!folded} onClick={toggle}>
              <span aria-hidden>{folded ? "▸" : "▾"}</span> {gr.label}
              {folded && <span className={s.linCount}> · {fams.length} families · click to show</span>}
            </button>
          </h3>
        )}
        {folded ? (
          // one line: every family's bar, overlaid
          <div className={s.foldLine} aria-hidden><span /><span className={s.track}>
            {fams.map((f) => <span key={f.family}>{bar(f.range_ma, { background: dietOf(f).fill, borderColor: dietOf(f).color, opacity: .5 }, s.bar)}</span>)}
          </span></div>
        ) : shown.length ? shown.map((f) => {
          const on = f.family === state.selected;
          const famRow = (
            <button key={f.family} className={`${s.row} ${on ? s.on : ""}`}
              {...rowProps(`${f.family}, ${fRange(f.range_ma)}, ${dietOf(f).label}`, famTip(f), () => dispatch({ type: "select", family: f.family }))}>
              <span className={s.name}>{sil(f.phylopic?.svg)}<span>{f.family}{on && <span className={s.n}> · {fNum(data.genera[f.family]?.genera.length ?? 0)}</span>}</span></span>
              <span className={s.track}>{bar(f.range_ma, { background: dietOf(f).fill, borderColor: dietOf(f).color }, `${s.bar} ${on ? s.barOn : ""}`)}</span>
            </button>
          );
          if (!on) return famRow;
          const gs = (data.genera[f.family]?.genera ?? []).slice().sort((a, b) => b.range_ma[0] - a.range_ma[0]);
          const vis = gs.filter((g) => over(g.range_ma)), hid = gs.length - vis.length;
          return (
            // the followed family and its genera, on a soft amber ground
            <div key={f.family} className={s.followed}>
              {famRow}
              {vis.map((g) => {
                const me = g.genus === state.genus;
                return (
                  <button key={g.genus} className={`${s.row} ${s.genus} ${me ? s.me : ""}`}
                    {...rowProps(`${g.genus}, genus of ${f.family}, ${fRange(g.range_ma)}`, genTip(f, g), () => dispatch({ type: "genus", family: f.family, genus: g.genus }))}>
                    <span className={s.name}>{sil(g.phylopic?.svg ?? f.phylopic?.svg, !g.phylopic)}<i>{g.genus}</i></span>
                    <span className={s.track}>{bar(g.range_ma, me ? { background: "var(--cursor)" } : { background: dietOf(f).fill, borderColor: dietOf(f).color }, `${s.bar} ${s.gBar}`)}</span>
                  </button>
                );
              })}
              {hid > 0 && <p className={s.more}>+ {hid} more outside this period</p>}
            </div>
          );
        }) : <p className={s.more}>None in this period</p>}
      </div>
    );
  });

  return (
    <section className={`card ${s.card}`} aria-label="Families through time">
      <p className={s.head}>
        {zoomed
          ? <>{zoomName ?? `${fMa(Math.round(dom[0]))}–${fMa(Math.round(dom[1]))} Ma`} · <button className={s.link} onClick={() => zoomTo(...FULL, null)}>show all periods</button></>
          : <><b>{fNum(nowN)}</b> dinosaur genera on record · drag the chart · click a period to zoom in</>}
      </p>
      <div className={s.grid}>
        <span />
        <div ref={deckRef} className={s.deck}>
          <svg width={W} height={deckH} className={s.deckSvg}>
            <rect x={0} y={0} width={W} height={CH} fill="transparent" className={s.drag}
              onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag(e); }}
              onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) drag(e); }} />
            <defs><clipPath id="when-clip"><rect x={0} y={0} width={W} height={deckH} /></clipPath></defs>
            <path d={divPath} className={s.area} pointerEvents="none" clipPath="url(#when-clip)" />
            {data.periods.filter((p) => over([p.start, p.end])).map((p) => {
              const a = Math.max(0, x(p.start)), w = Math.min(W, x(p.end)) - a - 1, now = t <= p.start && t > p.end;
              const label = w > 96 ? p.name : w > 46 ? short(p.name) : "";
              return (
                <g key={p.name} className={s.zoomable} onClick={() => zoomName === p.name ? zoomTo(...FULL, null) : zoomTo(p.start, p.end, p.name)}
                  onPointerMove={(e) => tip.show(timeTip(p.name, p.start, p.end), e)} onPointerLeave={() => tip.hide()}>
                  <rect x={a} y={CH + 4} width={Math.max(0, w)} height={BH} style={{ fill: periodFill(p.name) }} />
                  {label && <text x={a + w / 2} y={CH + 4 + 14} textAnchor="middle" className={`${s.perLabel} ${now ? s.perNow : ""}`}>{label}</text>}
                </g>
              );
            })}
            {data.stages.filter((st) => over([st.start, st.end])).map((st) => {
              const a = Math.max(0, x(st.start)), w = Math.min(W, x(st.end)) - a - 1, now = t <= st.start && t > st.end;
              const per = data.periods.find((p) => st.start <= p.start + 0.01 && st.end >= p.end - 0.01)?.name ?? "";
              return (
                <g key={st.name} className={s.zoomable} onClick={() => zoomName === st.name ? zoomTo(...FULL, null) : zoomTo(st.start, st.end, st.name)}
                  onPointerMove={(e) => tip.show(timeTip(st.name, st.start, st.end), e)} onPointerLeave={() => tip.hide()}>
                  <rect x={a} y={CH + 4 + BH + 2} width={Math.max(0, w)} height={SH - 2} style={{ fill: periodFill(per) }} className={`${s.stage} ${now ? s.stageNow : ""}`} />
                  {w > st.name.length * 6 + 6 && <text x={a + w / 2} y={CH + 4 + BH + 13} textAnchor="middle" className={s.stageLabel}>{st.name}</text>}
                </g>
              );
            })}
            {x.ticks(zoomed ? 6 : 8).map((m) => <text key={m} x={x(m)} y={deckH - 4} textAnchor="middle" className={s.tick}>{m}</text>)}
            {EXTINCTIONS.filter((e) => e.ma <= dom[0] && e.ma >= dom[1]).map((e) => (
              <g key={e.ma} pointerEvents="none">
                <line x1={x(e.ma)} x2={x(e.ma)} y1={0} y2={CH + 4 + BH + SH} className={s.ext} />
                <text x={x(e.ma) - 5} y={CH - 6} textAnchor="end" className={s.extLabel}>{W < 480 ? e.short : e.label}</text>
              </g>
            ))}
            {inView && <g pointerEvents="none">
              <line x1={x(t)} x2={x(t)} y1={0} y2={deckH - 18} className={s.nowLine} />
              <circle cx={x(t)} cy={y(nowN)} r={4.5} className={s.nowDot} />
            </g>}
          </svg>
        </div>
      </div>
      <div className={s.rows}>
        {/* the lines that run through every row: extinctions and now */}
        <div className={s.overlay} aria-hidden>
          {EXTINCTIONS.filter((e) => e.ma <= dom[0] && e.ma >= dom[1]).map((e) => <span key={e.ma} className={s.extV} style={{ left: `${pct(e.ma)}%` }} />)}
          {inView && <span className={s.nowV} style={{ left: `${pct(t)}%` }} />}
        </div>
        {lineages}
      </div>
    </section>
  );
}
