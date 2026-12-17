import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { area, curveStepAfter, hierarchy, max, mean, min, scaleLinear, type HierarchyNode, type ScaleLinear } from "d3";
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
   The followed family sits on a soft amber ground; its row opens and folds its genera (folded at first). Families are in
   family-tree order, with the tree's branches drawn under the bars: each group splits at its oldest fossil, and the way to
   the followed family is amber. */

const FULL: Range = [252, 66];
const periodFill = (name: string) => name.includes("Triassic") ? "var(--period-tri)" : name.includes("Jurassic") ? "var(--period-jur)" : "var(--period-cre)";
const short = (name: string) => name.replace("Middle", "Mid").replace("Triassic", "Tri.").replace("Jurassic", "Jur.").replace("Cretaceous", "Cret.");
const CH = 70, BH = 20, SH = 16; // deck: genera chart, periods, stages
const FEW = 5; // genera shown at first when a genus is followed
type GenView = "closed" | "some" | "all";

export function When() {
  const { data, state, dispatch } = useStore();
  const tip = useTooltip();
  const deckRef = useRef<HTMLDivElement>(null);
  const W = useWidth(deckRef, 600); // the time axis' width (the right column)
  const [dom, setDom] = useState<Range>(FULL);
  const [zoomName, setZoomName] = useState<string | null>(null);
  const [openLin, setOpenLin] = useState<Set<LineageKey>>(new Set());
  // the followed family's genera: folded; a few (the followed genus and its neighbours); or all. A followed genus opens its
  // family on a few, a followed family starts folded. Kept per family, so following another one starts afresh.
  const [genView, setGenView] = useState<{ fam: string | null; view: GenView }>({ fam: null, view: "closed" });
  const gv: GenView = genView.fam === state.selected ? genView.view : state.genus ? "some" : "closed";
  const setGv = (view: GenView) => setGenView({ fam: state.selected, view });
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
      <span>{f.family !== state.selected ? "Click to follow it" : gv !== "closed" ? "You're following it · click to fold its genera" : "You're following it · click to show its genera"}</span></>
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
    const tree = familyTree(fams.filter((f) => over(f.range_ma) || f.family === state.selected), gr.key, (f) => data.genera[f.family]?.path ?? []);
    const shown = tree.leaves().map((l) => l.data.fam!);
    return (
      <div key={gr.key} className={s.lineage}>
        {!folded && shown.length > 0 && <Branches tree={tree} x={x} W={W} followed={state.selected} layoutKey={`${shown.map((f) => f.family).join()}|${gv}|${state.genus}|${W}`} />}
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
          const on = f.family === state.selected, open = on && gv !== "closed";
          const nGen = data.genera[f.family]?.genera.length ?? 0;
          const famRow = (
            // the followed family's row opens and folds its genera; any other row follows its family
            <button key={f.family} data-fam={f.family} className={`${s.row} ${on ? s.on : ""}`} aria-expanded={on ? open : undefined}
              {...rowProps(on ? `${f.family}: ${open ? "fold" : "show"} its ${nGen} genera` : `${f.family}, ${fRange(f.range_ma)}, ${dietOf(f).label}`, famTip(f),
                on ? () => setGv(open ? "closed" : state.genus ? "some" : "all") : () => dispatch({ type: "select", family: f.family }))}>
              <span className={s.name}>{sil(f.phylopic?.svg)}<span className={s.nameText}>{f.family}{on && <span className={s.n}><span aria-hidden>{open ? "▾" : "▸"}</span> {fNum(nGen)} genera</span>}</span></span>
              <span className={s.track} data-track>{bar(f.range_ma, { background: dietOf(f).fill, borderColor: dietOf(f).color }, `${s.bar} ${on ? s.barOn : ""}`)}</span>
            </button>
          );
          if (!on) return famRow;
          const gs = (data.genera[f.family]?.genera ?? []).slice().sort((a, b) => b.range_ma[0] - a.range_ma[0]);
          // a few: the followed genus with its neighbours in time (always shown, even outside a zoomed period)
          const i = gs.findIndex((g) => g.genus === state.genus), from = Math.max(0, Math.min(gs.length - FEW, i - Math.floor(FEW / 2)));
          const pool = gv === "some" && i >= 0 ? gs.slice(from, from + FEW) : gs;
          const vis = open ? pool.filter((g) => over(g.range_ma) || g.genus === state.genus) : [];
          const hid = open ? pool.length - vis.length : 0, rest = gv === "some" && i >= 0 ? gs.length - pool.length : 0;
          return (
            // the followed family and its genera, on a soft amber ground
            <div key={f.family} className={`${s.followed} ${open ? s.followedOpen : ""}`}>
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
              {open && rest > 0 && <button className={s.moreBtn} onClick={() => setGv("all")}>Show all {fNum(gs.length)} genera</button>}
              {open && gv === "all" && state.genus && gs.length > FEW && <button className={s.moreBtn} onClick={() => setGv("some")}>Show fewer</button>}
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

/* ---------- the family tree under the bars ---------- */

type TreeNode = { name: string; fam?: Family; children: TreeNode[] };
const CLADE: Record<LineageKey, string> = { theropoda: "Theropoda", sauropodomorpha: "Sauropodomorpha", ornithischia: "Ornithischia" };

/** A lineage's families as a tree, from the groups on their paths below the lineage; older groups first, so relatives sit together. */
function familyTree(fams: Family[], key: LineageKey, pathOf: (f: Family) => string[]) {
  const root: TreeNode = { name: CLADE[key], children: [] };
  for (const f of fams) {
    const path = pathOf(f), ix = path.indexOf(CLADE[key]);
    let n = root;
    for (const c of ix < 0 ? [] : path.slice(ix + 1, -1)) {
      let k = n.children.find((q) => q.name === c && !q.fam);
      if (!k) n.children.push(k = { name: c, children: [] });
      n = k;
    }
    n.children.push({ name: f.family, fam: f, children: [] });
  }
  const oldest = (d: HierarchyNode<TreeNode>) => max(d.leaves(), (l) => l.data.fam?.range_ma[0] ?? 0) ?? 0;
  return hierarchy(root, (d) => d.children).sort((a, b) => oldest(b) - oldest(a));
}

/** The branches, over the rows' backgrounds and under the bars. Each family's bar is measured, so the lines meet it whatever the
    rows' heights (the followed family open or not, phones with the bar on a line of its own). */
function Branches({ tree, x, W, followed, layoutKey }: { tree: HierarchyNode<TreeNode>; x: ScaleLinear<number, number>; W: number; followed: string | null; layoutKey: string }) {
  const ref = useRef<SVGSVGElement>(null);
  const [ys, setYs] = useState<Record<string, number>>({});
  useLayoutEffect(() => {
    const svg = ref.current, box = svg?.parentElement;
    if (!svg || !box) return;
    const measure = () => {
      const top = svg.getBoundingClientRect().top, m: Record<string, number> = {};
      box.querySelectorAll<HTMLElement>("[data-fam]").forEach((row) => {
        const r = (row.querySelector("[data-track]") ?? row).getBoundingClientRect();
        m[row.dataset.fam!] = Math.round(r.top + r.height / 2 - top);
      });
      setYs((prev) => (JSON.stringify(prev) === JSON.stringify(m) ? prev : m));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(box);
    return () => ro.disconnect();
  }, [layoutKey]);

  const cx = (m: number) => Math.max(0, Math.min(W, x(m)));
  const onPath = new Set(tree.leaves().find((l) => l.data.fam?.family === followed)?.ancestors() ?? []);
  const pos = new Map<HierarchyNode<TreeNode>, [number, number]>();
  const lines: ReactNode[] = [];
  tree.eachAfter((nd) => {
    const f = nd.data.fam;
    if (f) { pos.set(nd, [f.range_ma[1] < x.domain()[0] && f.range_ma[0] > x.domain()[1] ? cx(f.range_ma[0]) : 0, ys[f.family] ?? 0]); return; }
    const kids = nd.children ?? [];
    if (kids.length === 1) { pos.set(nd, pos.get(kids[0])!); return; } // one child: no split to draw
    const kp = kids.map((k) => pos.get(k)!), px = Math.max(0, (min(kp, (p) => p[0]) ?? 0) - 12), py = mean(kp, (p) => p[1]) ?? 0;
    pos.set(nd, [px, py]);
    kids.forEach((k, i) => lines.push(<path key={`${nd.data.name}-${i}`} d={`M${px},${kp[i][1]}H${kp[i][0]}`} className={onPath.has(k) ? s.brOn : s.br} />));
    lines.push(<path key={`${nd.data.name}-v`} d={`M${px},${min(kp, (p) => p[1])}V${max(kp, (p) => p[1])}`} className={s.br} />);
    if (onPath.has(nd)) {
      const ky = min(kids.filter((k) => onPath.has(k)).map((k) => pos.get(k)![1])) ?? py;
      lines.push(<path key={`${nd.data.name}-on`} d={`M${px},${py}V${ky}`} className={s.brOn} />);
    }
    lines.push(<circle key={`${nd.data.name}-o`} cx={px} cy={py} r={2.2} className={onPath.has(nd) ? s.brDotOn : s.brDot} />);
  });
  return <svg ref={ref} className={s.branches} width={W} aria-hidden>{Object.keys(ys).length > 0 && lines}</svg>;
}
