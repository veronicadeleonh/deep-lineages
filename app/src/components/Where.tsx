import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { geoCircle, geoDistance, geoEqualEarth, geoPath, group, median, minIndex, ticks, type GeoPermissibleObjects } from "d3";
import landUrl from "../assets/land-110m.json?url";
import { dietOf } from "../constants";
import { loadSnapshot, silhouetteUrl, type Snapshot } from "../data";
import { fNum, fRange } from "../format";
import { useWidth } from "../hooks";
import { useStore } from "../state";
import type { Family, Fossil, Genus } from "../types";
import { useTooltip } from "./Tooltip";
import s from "./Where.module.css";

/* Where was it found: its fossil sites on a map (today's, or the world at the time on the bar), the continents they're on
   beside it, and below, whose fossils were also found in the area you pick (500 km around a site you click, or a
   continent). By default the list holds the genera whose fossils there date from its time; the others from the same area
   show on demand. The bar's time runs through the list as an amber line, and the map of the time follows it. */

const ZONE_KM = 500, FEW = 12;
/** Where dinosaur fossils cluster, so a zone gets a name. */
const HOTSPOTS: [string, number, number][] = [
  ["Montana & Dakotas", -107, 47], ["Alberta", -112, 51], ["Colorado Plateau", -108, 39], ["Texas & New Mexico", -102, 32], ["US East Coast", -76, 39.5],
  ["Patagonia", -69, -41], ["NW Argentina", -68, -30], ["Southern Brazil", -52, -22], ["England", -1.5, 51.5], ["France", 1, 45.5], ["Iberia", -3.5, 41],
  ["Germany & Austria", 13, 48.5], ["Romania (Hațeg)", 23, 45.5], ["Morocco", -4, 31], ["Niger", 8, 17], ["Tanzania", 36, -10], ["South Africa & Lesotho", 27, -28.5],
  ["Madagascar", 46.5, -16.5], ["Gobi", 105, 42.5], ["Liaoning & Inner Mongolia", 120, 41], ["Sichuan & Yunnan", 104, 27], ["Central Asia", 67, 42], ["India", 77, 22],
  ["Japan", 136, 36], ["Queensland", 143, -22], ["Antarctic Peninsula", -60, -65],
];
type LngLat = [number, number];
type Place = { kind: "zone"; at: LngLat; label: string } | { kind: "continent"; name: string };
type Found = { g: Genus; f: Family; a: number; b: number };

const km = (p: LngLat, q: LngLat) => geoDistance(p, q) * 6371;
/** Same rule as scripts/build_families.py, so the continents match the rest of the app. */
const continentOf = ([lo, la]: LngLat) => lo < -30 ? (la < 12 ? "South America" : "North America") : la < -10 && lo > 110 ? "Oceania" : lo < 60 ? (la < 37 ? "Africa" : "Europe") : "Asia";
const placeName = ([lon, lat]: LngLat) => {
  const h = HOTSPOTS.map(([n, a, b]) => [n, km([a, b], [lon, lat])] as const).sort((p, q) => p[1] - q[1])[0];
  return h[1] < 400 ? h[0] : `${Math.abs(lat).toFixed(0)}°${lat < 0 ? "S" : "N"} ${Math.abs(lon).toFixed(0)}°${lon < 0 ? "W" : "E"}`;
};
/* The land of the time: one supercontinent, Pangaea, until about 200 Ma; then Laurasia in the north and Gondwana in the
   south (India was part of Gondwana). */
const isIndia = ([lo, la]: LngLat) => lo > 66 && lo < 92 && la < 30 && la > 5;
const landThen = (p: LngLat, T: number) => T >= 200 ? "Pangaea" : ["South America", "Africa", "Oceania"].includes(continentOf(p)) || p[1] < -60 || isIndia(p) ? "Gondwana" : "Laurasia";
const landNote = (T: number) => T >= 200 ? "All land was one supercontinent, Pangaea." : T >= 180 ? "Pangaea was splitting into Laurasia, in the north, and Gondwana, in the south."
  : T >= 100 ? "The land was two supercontinents: Laurasia in the north, Gondwana in the south." : "Laurasia and Gondwana were breaking up into today's continents.";

export function Where() {
  const { data, state, dispatch } = useStore();
  const tip = useTooltip();
  const mapRef = useRef<HTMLDivElement>(null);
  const W = Math.min(useWidth(mapRef, 640), 760), H = Math.round(W * 0.5);
  const [then, setThen] = useState(false);
  const [placeFor, setPlaceFor] = useState<{ key: string; place: Place } | null>(null);
  const [others, setOthers] = useState(false);
  const [all, setAll] = useState(false);
  const [hi, setHi] = useState<string | null>(null);
  const [land, setLand] = useState<GeoPermissibleObjects | null>(null);
  useEffect(() => { fetch(landUrl).then((r) => r.json()).then(setLand, () => setLand(null)); }, []);

  // every genus of the app's families, by name
  const genusBy = useMemo(() => {
    const m = new Map<string, { g: Genus; f: Family }>();
    for (const f of data.families) for (const g of data.genera[f.family]?.genera ?? []) m.set(g.genus, { g, f });
    return m;
  }, [data]);
  // one dot per site, today
  const allSites = useMemo(() => [...new Map(data.fossils.filter((x) => x.here).map((x) => [x.loc, x])).values()], [data]);

  const fam = state.selected ? data.families.find((f) => f.family === state.selected) : undefined;
  const g = state.genus && fam ? data.genera[fam.family]?.genera.find((x) => x.genus === state.genus) : undefined;
  const name = g?.genus ?? fam?.family ?? "";
  const [ra, rb] = g?.range_ma ?? fam?.range_ma ?? [0, 0];
  const mine = useMemo(() => new Set(g ? [g.genus] : (fam ? data.genera[fam.family]?.genera ?? [] : []).map((x) => x.genus)), [g, fam, data]);
  const mySites = useMemo(() => [...new Map(data.fossils.filter((x) => x.here && mine.has(x.genus)).map((x) => [x.loc, x])).values()], [data, mine]);

  // the world at the time on the bar: the nearest paleomap
  const T = data.nearestSnap(state.t);
  const [shot, setShot] = useState<{ t: number; snap: Snapshot } | null>(null);
  useEffect(() => {
    if (!then) return;
    let live = true;
    loadSnapshot(T, data.paleo).then((snap) => live && setShot({ t: T, snap }));
    return () => { live = false; };
  }, [then, T, data.paleo]);
  const snap = then && shot?.t === T ? shot.snap : null;

  // the place: picked, or 500 km around its densest sites (a new dinosaur starts there again)
  const key = `${state.selected}|${state.genus}`;
  const auto = useMemo<Place | null>(() => {
    if (!mySites.length) return null;
    const best = mySites.map((x) => [x, mySites.filter((q) => km(x.here!, q.here!) <= ZONE_KM).length] as const).sort((p, q) => q[1] - p[1])[0][0];
    return { kind: "zone", at: best.here!, label: placeName(best.here!) };
  }, [mySites]);
  const place = placeFor?.key === key ? placeFor.place : auto;
  const pickPlace = (p: Place | null) => { setPlaceFor(p ? { key, place: p } : null); setAll(false); tip.hide(); };
  const inPlace = (x: Fossil) => !!x.here && !!place && (place.kind === "continent" ? continentOf(x.here) === place.name : km(x.here, place.at) <= ZONE_KM);

  /* ---------- the map ---------- */
  const pr = useMemo(() => geoEqualEarth().fitSize([W, H], { type: "Sphere" }), [W, H]);
  const path = geoPath(pr);
  const at = (x: Fossil): LngLat | null => {
    const p = then ? snap?.locs?.[x.loc] : x.here;
    return p ? (pr(p) as LngLat) : null;
  };
  const conts = [...group(mySites, (x) => continentOf(x.here!))].map(([c, xs]) => [c, xs.length, xs[0]] as const).sort((p, q) => q[1] - p[1]);
  const greyThen = useMemo(() => !snap?.locs ? [] : [...new Map(data.fossils.filter((x) => x.max >= T - 6 && x.min <= T + 6 && snap.locs![x.loc]).map((x) => [x.loc, x])).values()], [snap, data, T]);
  const shown = mySites.filter((x) => at(x)).length;
  // the zone on the map; on the paleomap it moves with the land (centred on the nearest site there)
  let zone: { c: LngLat; label: string } | null = null;
  if (place?.kind === "zone") {
    if (!then) zone = { c: place.at, label: place.label };
    else if (snap?.locs) {
      const near = data.fossils.filter((x) => x.here && snap.locs![x.loc]).sort((p, q) => km(p.here!, place.at) - km(q.here!, place.at))[0];
      if (near && km(near.here!, place.at) < ZONE_KM) zone = { c: snap.locs[near.loc], label: place.label };
    }
  }
  const landLabels = !snap?.locs ? [] : [...group(data.fossils.filter((x) => x.here && snap.locs![x.loc]), (x) => landThen(x.here!, T))]
    .filter(([, xs]) => xs.length >= 20).map(([n, xs]) => ({ n, p: pr([median(xs, (x) => snap.locs![x.loc][0])!, median(xs, (x) => snap.locs![x.loc][1])!]) as LngLat }));

  /* ---------- the list ---------- */
  const found = useMemo(() => {
    const by = new Map<string, Found>();
    for (const x of data.fossils) {
      const m = genusBy.get(x.genus);
      if (!m || !inPlace(x)) continue;
      const o = by.get(x.genus) ?? { ...m, a: 0, b: 999 };
      o.a = Math.max(o.a, x.max); o.b = Math.min(o.b, x.min);
      by.set(x.genus, o);
    }
    return [...by.values()].sort((p, q) => q.a - p.a);
  }, [data, genusBy, place]); // eslint-disable-line react-hooks/exhaustive-deps
  const sameTime = (o: Found) => o.a > rb && o.b < ra;
  const same = found.filter((o) => mine.has(o.g.genus) || sameTime(o));
  const list = others ? found : same;
  const t = state.t;
  // a few at first: the ones closest to the time on the bar (dragging it walks through the list); it is always among them
  let rows = list;
  if (!all && list.length > FEW) {
    const i = minIndex(list, (o) => (o.a >= t && o.b <= t ? 0 : Math.min(Math.abs(o.a - t), Math.abs(o.b - t))) + Math.abs((o.a + o.b) / 2 - t) / 1000);
    const from = Math.max(0, Math.min(list.length - FEW, i - Math.floor(FEW / 2)));
    rows = list.slice(from, from + FEW);
    if (!rows.some((o) => mine.has(o.g.genus))) { const own = list.filter((o) => mine.has(o.g.genus)).slice(0, 3); const keep = new Set([...own, ...rows.slice(0, FEW - own.length)]); rows = list.filter((o) => keep.has(o)); }
  }
  const A = Math.max(...rows.map((o) => o.a), ra) + 2, B = Math.max(66, Math.min(...rows.map((o) => o.b), rb) - 2);
  const pct = (m: number) => ((A - m) / (A - B)) * 100;
  const nSame = same.filter((o) => !mine.has(o.g.genus)).length, nOther = found.length - same.length;
  const where = place?.kind === "continent" ? `in ${place.name}` : place ? `within ${ZONE_KM} km of ${place.label}` : "";

  const genTip = (o: Found) => {
    const svg = o.g.phylopic?.svg ?? o.f.phylopic?.svg;
    return <>{svg && <img className="sil" src={silhouetteUrl(svg)} alt="" style={o.g.phylopic ? undefined : { opacity: .45 }} />}
      <b><i>{o.g.genus}</i></b><br /><span>Here: {fRange([o.a, o.b])}</span><br />
      <span>{o.f.family} · {dietOf(o.f).label.toLowerCase()}</span><br />
      <span>{o.g.genus === state.genus ? "You're following it" : "Click to follow it"}</span></>;
  };
  if (!fam) return <section className={`card ${s.card}`}><p className={s.note}>Follow a dinosaur to see where its fossils were found.</p></section>;

  return (
    <section className={`card ${s.card}`} aria-label={`Where ${name} fossils were found`}>
      <div className={`${s.seg} segmented`} role="group" aria-label="Map">
        <button aria-pressed={!then} onClick={() => setThen(false)}>Today</button>
        <button aria-pressed={then} onClick={() => setThen(true)}>The world {T} million years ago</button>
      </div>
      <div className={s.row}>
        <div ref={mapRef} className={s.map}>
          <svg width={W} height={H} role="img" aria-label={`${then ? `The world ${T} million years ago` : "Today's map"}: where ${name} fossils were found, in amber`}>
            <path d={path({ type: "Sphere" }) ?? ""} className={s.ocean} />
            {(then ? snap?.coast : land) && <path d={path((then ? snap!.coast : land)!) ?? ""} className={s.land} />}
            {(then ? greyThen : allSites).map((x) => { const p = then ? pr(snap!.locs![x.loc]) : pr(x.here!); return p ? <circle key={x.loc} cx={p[0]} cy={p[1]} r={2.2} className={s.other} /> : null; })}
            {landLabels.map(({ n, p }) => {
              const y = p[1] + (n === "Gondwana" ? 26 : -22), zc = zone && pr(zone.c);
              if (zc && Math.abs(zc[0] - p[0]) < 90 && Math.abs(zc[1] - y) < 50) return null; // the area's name wins
              return <text key={n} x={p[0]} y={y} textAnchor="middle" className={s.landName}>{n}</text>;
            })}
            {zone && (() => { const c = pr(zone.c)!, top = pr([zone.c[0], zone.c[1] + ZONE_KM / 111.2])!, half = (zone.label.length + 9) * 3.6; /* the name stays inside the map */ return <g pointerEvents="none">
              <path d={path(geoCircle().center(zone.c).radius(ZONE_KM / 111.2)()) ?? ""} className={s.zone} />
              <text x={Math.max(half, Math.min(W - half, c[0]))} y={Math.max(14, c[1] - Math.abs(c[1] - top[1]) - 6)} textAnchor="middle" className={s.zoneName}>{zone.label} · {ZONE_KM} km</text>
            </g>; })()}
            {mySites.map((x) => { const p = at(x); return p ? <circle key={x.loc} cx={p[0]} cy={p[1]} r={5} className={s.mine}
              onClick={() => pickPlace({ kind: "zone", at: x.here!, label: placeName(x.here!) })}
              onPointerMove={(e) => tip.show(<><b>{placeName(x.here!)}</b><br /><span>Click to see whose fossils were also found around here</span></>, e)} onPointerLeave={() => tip.hide()} /> : null; })}
            {hi && data.fossils.filter((x) => x.genus === hi).map((x) => { const p = at(x); return p ? <circle key={`h${x.loc}`} cx={p[0]} cy={p[1]} r={6} className={s.hi} /> : null; })}
          </svg>
          {then && !snap && <p className={s.note}>Loading the world of {T} Ma…</p>}
          {then && snap && shown < mySites.length && <p className={s.note}>{shown
            ? `${shown} of its ${mySites.length} sites are on this map of ${T} Ma; the others are from other times.`
            : `None of its sites date from ${T} Ma: its fossils are from ${fRange([ra, rb])}. Drag the time on the bar back to then.`}</p>}
        </div>

        {/* beside the map: its sites by continent (each one a place for the list), the key */}
        <div className={s.side}>
          <p className={s.label}>Where its fossils were found</p>
          <p className={s.big}><b>{fNum(mySites.length)}</b> fossil site{mySites.length === 1 ? "" : "s"}{conts.length > 1 ? `, on ${conts.length} continents` : conts.length ? ` in ${conts[0][0]}` : ""}</p>
          <ul className={s.conts}>
            {conts.map(([c, n, x]) => {
              const on = place?.kind === "continent" && place.name === c;
              return <li key={c}><button aria-pressed={on} onClick={() => pickPlace(on ? null : { kind: "continent", name: c })}>
                <span>{c}{then && <small>then {landThen(x.here!, T)}</small>}</span><span className={s.n}>{fNum(n)}</span>
              </button></li>;
            })}
          </ul>
          <p className={s.label}>On the map</p>
          <ul className={s.key}>
            <li><i className={s.swMine} />where {name} fossils were found</li>
            <li><i className={s.swOther} />{then ? `other fossil sites from about ${T} Ma` : "every other dinosaur fossil site"}</li>
            {place?.kind === "zone" && <li><i className={s.swZone} />the area of the list below: {ZONE_KM} km around {place.label}</li>}
          </ul>
          {then && <p className={s.note}>{landNote(T)}</p>}
          <p className={s.note}>Click a site on the map, or a continent, to see whose fossils were also found there.</p>
        </div>
      </div>

      {/* whose fossils were also found in the place */}
      {place && <div className={s.guide}>
        <h3 className={s.guideTitle}>Whose fossils were also found {where}?</h3>
        {!found.length ? <p className={s.note}>No genus from the app's families here.</p> : <>
          <p className={s.sub}>Fossils of <b>{fNum(nSame)}</b> other genera found here date from the time {name} lived
            {nOther > 0 && <>; {fNum(nOther)} more are from other times, in the same area · <button className={s.link} onClick={() => { setOthers(!others); setAll(false); }}>{others ? "hide them" : "show them"}</button></>}.</p>
          <div className={s.axis} aria-hidden><span /><span className={s.track}>
            {ticks(B, A, W < 480 ? 3 : 6).map((m) => <i key={m} style={{ left: `${pct(m)}%` }}>{m}</i>)}
            <b className={s.unit}>million years ago</b>
          </span></div>
          <div className={s.rows} onPointerLeave={() => { tip.hide(); setHi(null); }}>
            <div className={s.band} style={{ ["--a" as string]: pct(ra) / 100, ["--w" as string]: (pct(rb) - pct(ra)) / 100 }} aria-hidden />
            {t <= A && t >= B && <div className={s.now} style={{ ["--a" as string]: pct(t) / 100 }} aria-hidden />}
            {rows.map((o) => {
              const me = mine.has(o.g.genus), apart = !me && !sameTime(o), alive = o.a >= t && o.b <= t;
              const svg = o.g.phylopic?.svg ?? o.f.phylopic?.svg;
              return (
                <button key={o.g.genus} className={`${s.gRow} ${me ? s.me : ""} ${apart ? s.apart : ""} ${alive ? s.alive : ""}`}
                  aria-label={`${o.g.genus}, ${o.f.family}: fossils here ${fRange([o.a, o.b])}. Follow it`}
                  onClick={() => { tip.hide(); dispatch({ type: "genus", family: o.f.family, genus: o.g.genus }); }}
                  onPointerMove={(e: PointerEvent) => { tip.show(genTip(o), e); setHi(o.g.genus); }}>
                  <span className={s.name}>
                    {svg ? <i className={`${s.sil} ${o.g.phylopic ? "" : s.faint}`} style={{ ["--src" as string]: `url("${silhouetteUrl(svg)}")` }} aria-hidden /> : <i className={s.sil} aria-hidden />}
                    <i>{o.g.genus}</i><small>{o.f.family}</small>
                  </span>
                  <span className={s.track}><span className={s.bar} style={{ left: `${pct(o.a)}%`, width: `${Math.max(.6, pct(o.b) - pct(o.a))}%`, background: me ? "var(--cursor)" : dietOf(o.f).fill, borderColor: me ? "var(--cursor)" : dietOf(o.f).color }} /></span>
                </button>
              );
            })}
          </div>
          {list.length > FEW && <button className={`${s.link} ${s.more}`} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${fNum(list.length)}`}</button>}
          <p className={s.note}>Each bar runs from the genus' oldest to its youngest fossil found in this area; the amber band is when {name} lived, the amber line the time on the bar above (drag it to move through time).</p>
        </>}
      </div>}
    </section>
  );
}

