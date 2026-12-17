import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { arc as d3arc, cluster, hierarchy, mean, type HierarchyNode, type HierarchyPointNode } from "d3";
import { CLADE_NOTES, GROUPS, dietOf, groupOf } from "../constants";
import { silhouetteUrl } from "../data";
import { fMa, fNum, fRange } from "../format";
import { useWidth } from "../hooks";
import { useStore } from "../state";
import type { AppData, Family, Genus, LineageKey } from "../types";
import { useTooltip } from "./Tooltip";
import s from "./Relatives.module.css";

/* Who are its relatives: every genus in a circle, from Dinosauria at the centre out through its groups and families.
   The way to the followed dinosaur is amber. Click a lineage, a family or a group on the amber way to go in (the circle
   then shows only that part); the crumbs above go back out, and the ones on the amber way are amber too, so the way runs
   on from the crumbs into the circle. Click a genus to follow it. The circle keeps its size at every level. */

type Node = { name: string; lin?: LineageKey; fam?: Family; gen?: Genus; children?: Node[] };
const CLADE: Record<LineageKey, string> = { theropoda: "Theropoda", sauropodomorpha: "Sauropodomorpha", ornithischia: "Ornithischia" };
const LABEL = Object.fromEntries(GROUPS.map((g) => [g.key, g.label])) as Record<LineageKey, string>;
const periodColor = (ma: number) => (ma > 201.4 ? "var(--period-tri)" : ma > 143.1 ? "var(--period-jur)" : "var(--period-cre)");
const nameOf = (n: Node) => (n.lin ? LABEL[n.lin] : n.name);
const pt = (a: number, r: number): [number, number] => [r * Math.sin(a), -r * Math.cos(a)];

/** Dinosauria › (Saurischia ›) lineage › the groups on each family's path › family › genera. */
function lifeCircle(data: AppData): Node {
  const root: Node = { name: "Dinosauria", children: [] };
  const into = (node: Node, path: string[]) => {
    for (const c of path) {
      let n = node.children!.find((k) => k.name === c && !k.fam);
      if (!n) node.children!.push(n = { name: c, children: [] });
      node = n;
    }
    return node;
  };
  for (const gr of GROUPS) {
    const clade = CLADE[gr.key], lin = into(root, gr.key === "ornithischia" ? [clade] : ["Saurischia", clade]);
    lin.lin = gr.key;
    for (const f of data.families.filter((x) => groupOf(x)?.key === gr.key)) {
      const path = data.genera[f.family]?.path ?? [], ix = path.indexOf(clade);
      const gens = data.genera[f.family]?.genera ?? [];
      into(lin, ix < 0 ? [] : path.slice(ix + 1, -1)).children!.push({ name: f.family, fam: f, children: gens.map((g) => ({ name: g.genus, fam: f, gen: g })) });
    }
  }
  return root;
}

export function Relatives() {
  const { data, state, dispatch } = useStore();
  const tip = useTooltip();
  const box = useRef<HTMLDivElement>(null);
  const crumbLine = useRef<HTMLSpanElement>(null);
  const W = useWidth(box, 800);
  // a followed genus opens the circle on its family; a followed family (or none) on the whole circle
  const startAt = () => (state.genus && state.selected ? state.selected : null);
  const [focusName, setFocusName] = useState<string | null>(startAt);

  const all = useMemo(() => hierarchy(lifeCircle(data)), [data]);
  const isFam = (d: HierarchyNode<Node>) => !!d.data.fam && !d.data.gen;
  const focus = (focusName && all.descendants().find((d) => d.data.name === focusName && !d.data.gen)) || all;
  const isTarget = (d: { data: Node }) => (state.genus ? d.data.gen?.genus === state.genus : !d.data.gen && d.data.fam?.family === state.selected);
  const way = new Set(all.descendants().find(isTarget)?.ancestors() ?? []);

  // following another dinosaur from anywhere in the app: a genus opens on its family; a family shows in the part you're
  // in if it's there, otherwise on the whole circle, so its amber way shows
  const followKey = `${state.selected}|${state.genus}`;
  const [seenKey, setSeenKey] = useState(followKey);
  if (seenKey !== followKey) {
    setSeenKey(followKey);
    if (state.genus) setFocusName(state.selected);
    else if (focusName && !way.has(focus)) setFocusName(null);
  }

  // the size: a square on phones; elsewhere as tall as the screen allows, and the same at every level (no jumps)
  const narrow = W < 600;
  const H = narrow ? W + 40 : Math.min(W, Math.max(480, window.innerHeight - 250));
  const few = focus.leaves().length <= 70; // few enough genera to name each one on the rim
  const R = Math.min(W, H) / 2 - (few ? (narrow ? 112 : 150) : (narrow ? 92 : 124)); // room for the names on the rim

  const h = useMemo(() => {
    const t = hierarchy(focus.data, (d) => d.children);
    return cluster<Node>().size([2 * Math.PI, Math.max(40, R)]).separation((a, b) => (a.parent === b.parent ? 1 : 2.2))(t);
  }, [focus, R]);
  const target = h.descendants().find(isTarget);
  const on = new Set(target?.ancestors() ?? []);

  // on phones the crumbs are one line that scrolls sideways: show its end, the part you are in
  useLayoutEffect(() => { const el = crumbLine.current; if (el) el.scrollLeft = el.scrollWidth; }, [focus]);

  const go = (name: string) => { tip.hide(); setFocusName(name === "Dinosauria" ? null : name); };
  const follow = (g: Genus, f: Family) => { tip.hide(); dispatch({ type: "genus", family: f.family, genus: g.genus }); };
  const keys = (fn: () => void) => ({ tabIndex: 0, role: "button", onKeyDown: (e: KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fn(); } } });
  const tipOn = (content: ReactNode) => ({ onPointerMove: (e: PointerEvent) => tip.show(content, e), onPointerLeave: () => tip.hide() });

  // mini cards on hover
  const genTip = (f: Family, g: Genus) => {
    const svg = g.phylopic?.svg ?? f.phylopic?.svg;
    return <>{svg && <img className="sil" src={silhouetteUrl(svg)} alt="" style={g.phylopic ? undefined : { opacity: .45 }} />}
      <b><i>{g.genus}</i></b><br /><span>{fRange(g.range_ma)} · {fNum(g.n)} fossil{g.n === 1 ? "" : "s"}</span><br />
      <span>{f.family} · {dietOf(f).label.toLowerCase()}</span><br />
      <span>{g.genus === state.genus ? "You're following it" : "Click to follow it"}</span></>;
  };
  const famTip = (f: Family, inside: boolean) => <>{f.phylopic?.svg && <img className="sil" src={silhouetteUrl(f.phylopic.svg)} alt="" />}
    <b>{f.family}</b><br /><span>{fRange(f.range_ma)} · {fNum(data.genera[f.family]?.genera.length ?? f.n_genera)} genera · {dietOf(f).label.toLowerCase()}</span>
    {!inside && <><br /><span>Click to go in</span></>}</>;
  const groupTip = (n: string) => <><b>{n}</b>{CLADE_NOTES[n] && <><br /><span>{CLADE_NOTES[n]}</span></>}<br /><span>Click to go in</span></>;

  // the time on the bar: the genera on record then in full, the others faded (so the circle moves with the bar)
  const t = state.t;
  const alive = (g: Genus) => g.range_ma[0] >= t && g.range_ma[1] <= t;
  const nAlive = focus.leaves().filter((l) => l.data.gen && alive(l.data.gen)).length;

  /* ---------- the drawing ---------- */
  const under: ReactNode[] = [], over: ReactNode[] = [];
  h.links().forEach((l, i) => {
    const [x1, y1] = pt(l.source.x, l.source.y), [x2, y2] = pt(l.target.x, l.target.y), [xm, ym] = pt(l.target.x, l.source.y);
    const d = `M${x1},${y1}A${l.source.y},${l.source.y} 0 0 ${l.target.x > l.source.x ? 1 : 0} ${xm},${ym}L${x2},${y2}`;
    if (on.has(l.target)) over.push(<path key={`l${i}`} d={d} className={s.wayLine} />);
    else under.push(<path key={`l${i}`} d={d} className={l.target.data.gen ? s.genLine : s.line} />);
  });
  const rim = (a: number, r: number, key: string, text: ReactNode, cls: string, props: object) => {
    const deg = (a * 180) / Math.PI - 90, flip = a > Math.PI, [lx, ly] = pt(a, r);
    return <text key={key} transform={`translate(${lx},${ly}) rotate(${flip ? deg + 180 : deg})`} textAnchor={flip ? "end" : "start"} dominantBaseline="central" className={cls} {...props}>{text}</text>;
  };
  // the outer ring: each family in its diet's colour, named when it has room (or is on the way)
  const ring = d3arc<{ startAngle: number; endAngle: number }>().innerRadius(R + 10).outerRadius(R + 20).cornerRadius(2);
  for (const fd of h.descendants().filter(isFam)) {
    const ls = fd.leaves(), a0 = ls[0].x - .006, a1 = ls[ls.length - 1].x + .006, f = fd.data.fam!, inside = fd === h;
    const act = inside ? {} : { onClick: () => go(f.family), ...tipOn(famTip(f, false)) };
    under.push(<path key={`r-${f.family}`} d={ring({ startAngle: a0, endAngle: a1 }) ?? ""} style={{ fill: dietOf(f).color }} className={`${s.ring} ${on.has(fd) ? s.ringOn : ""} ${inside ? "" : s.zoom} ${ls.some((l) => l.data.gen && alive(l.data.gen)) ? "" : s.past}`} {...act} />);
    if (!few && (a1 - a0 > (narrow ? .12 : .07) || on.has(fd)))
      under.push(rim((a0 + a1) / 2, R + 28, `rl-${f.family}`, f.family, `${s.famName} ${on.has(fd) ? s.nameOn : ""} ${s.zoom}`, { onClick: () => go(f.family), "aria-label": `Go into ${f.family}`, ...keys(() => go(f.family)), ...tipOn(famTip(f, false)) }));
  }
  // the genera: a dot each, coloured by the period of their first fossil; named on the rim once they fit
  for (const d of h.leaves() as HierarchyPointNode<Node>[]) {
    const g = d.data.gen, f = d.data.fam;
    if (!g || !f) continue;
    const [x, y] = pt(d.x, d.y), me = on.has(d), act = { onClick: () => follow(g, f), ...tipOn(genTip(f, g)) };
    (me ? over : under).push(<circle key={`g-${g.genus}`} cx={x} cy={y} r={me ? 6 : few ? 4 : 2.8} style={{ fill: me ? "var(--cursor)" : periodColor(g.range_ma[0]) }} className={`${s.dot} ${me ? s.dotOn : ""} ${alive(g) ? "" : s.past}`} {...act} />);
    if (few) under.push(rim(d.x, R + 28, `gl-${g.genus}`, g.genus, `${s.genName} ${me ? s.nameOn : ""} ${alive(g) || me ? "" : s.pastName}`, { ...act, "aria-label": `${g.genus}, ${f.family}: follow it`, ...keys(() => follow(g, f)) }));
  }
  // the groups on the amber way: a dot each, click one to go in
  for (const d of target ? target.ancestors().slice(1) : []) {
    if (d.data.fam || d === h) continue;
    const [x, y] = pt(d.x, d.y), n = d.data.name;
    over.push(<g key={`w-${n}`} className={s.wayDot} onClick={() => go(n)} aria-label={`Go into ${nameOf(d.data)}`} {...keys(() => go(n))} {...tipOn(groupTip(nameOf(d.data)))}>
      <circle cx={x} cy={y} r={10} fill="transparent" /><circle cx={x} cy={y} r={4.5} className={s.wayDotMark} />
    </g>);
  }
  // the lineages, named inside when the whole circle shows: click one to go in
  if (!narrow && focus === all) for (const d of h.descendants().filter((x) => x.data.lin)) {
    const [x, y] = pt(mean(d.leaves(), (l) => l.x) ?? 0, R * .58), lin = d.data.lin!;
    under.push(<text key={`lin-${lin}`} x={x} y={y} textAnchor="middle" className={`${s.linName} ${way.has(all.descendants().find((q) => q.data.lin === lin)!) ? s.nameOn : ""} ${s.zoom}`}
      onClick={() => go(d.data.name)} aria-label={`Go into the ${LABEL[lin].toLowerCase()}`} {...keys(() => go(d.data.name))}>{LABEL[lin]}</text>);
  }
  // the centre: the silhouette of the part shown over its name, on a clear disc
  const csvg = focus.data.fam?.phylopic?.svg ?? data.clades[focus.data.name]?.svg ?? data.clades.Dinosauria?.svg;
  const cr = Math.max(46, R * .26);

  const crumbs = focus.ancestors().reverse();
  const note = CLADE_NOTES[focus.data.name] ?? (isFam(focus) ? `${fNum(data.genera[focus.data.name]?.genera.length ?? 0)} genera` : "");
  const followName = state.genus ?? state.selected;

  return (
    <section className={`card ${s.card}`} aria-label="Every genus in a circle">
      <p className={s.key}>
        {/* each group of the key stays together: when there's no room for both, the second goes under the first */}
        <span className={s.keyGroup}>
          <span className={s.keyTitle}>Genera, by their first fossil</span>
          <span><i style={{ background: "var(--period-tri)" }} />Triassic</span><span><i style={{ background: "var(--period-jur)" }} />Jurassic</span><span><i style={{ background: "var(--period-cre)" }} />Cretaceous</span>
        </span>
        <span className={s.keyGroup}>
          <span className={s.keyTitle}>Outer ring, the family's diet</span>
          <span><i style={{ background: "var(--diet-herb)" }} />herbivore</span><span><i style={{ background: "var(--diet-carn)" }} />carnivore</span><span><i style={{ background: "var(--diet-other)" }} />no data</span>
        </span>
        <span className={s.keyGroup}>
          <span className={s.keyTitle}>At {fMa(Math.round(t))} Ma, the time on the bar</span>
          <span aria-live="polite">{fNum(nAlive)} of these genera on record; the others faded</span>
        </span>
      </p>
      {/* a fixed height, so the card keeps its size as you go in and out */}
      <nav className={s.crumbs} aria-label="Where the circle is">
        <span ref={crumbLine} className={s.crumbLine}>
          {crumbs.map((c, i) => {
            const last = i === crumbs.length - 1, cls = way.has(c) ? s.way : "";
            return <span key={c.data.name} className={s.crumb}>
              {i > 0 && <span aria-hidden className={s.sep}>›</span>}
              {last ? <b className={cls} aria-current="location">{nameOf(c.data)}</b> : <button className={cls} onClick={() => go(c.data.name)}>{nameOf(c.data)}</button>}
            </span>;
          })}
        </span>
        <span className={s.note}>{focus !== all ? note : ""}</span>
      </nav>
      <div ref={box} className={s.fig}>
        <svg width={W} height={H} className={s.svg} role="group"
          aria-label={`${nameOf(focus.data)}: its genera in a circle by group and family${followName ? `; the way to ${followName} in amber` : ""}`}>
          <g transform={`translate(${W / 2},${H / 2})`}>
            {under}{over}
            <circle r={cr} className={s.centre} />
            {csvg && <image href={silhouetteUrl(csvg)} x={-cr * .72} y={-cr * .62} width={cr * 1.44} height={cr * .8} preserveAspectRatio="xMidYMid meet" />}
            <text y={cr * .5} textAnchor="middle" className={s.centreName}>{nameOf(focus.data)}</text>
          </g>
        </svg>
      </div>
    </section>
  );
}
