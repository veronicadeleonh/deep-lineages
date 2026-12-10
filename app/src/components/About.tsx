/* About: what this is, in a few lines, the four views and the credits. A dialog over the app, opened from the title. */
import { useEffect, useMemo } from "react";
import { fNum } from "../format";
import { useStore } from "../state";
import s from "./About.module.css";

const VIEWS = [
  { icon: "▶", name: "Time machine", text: "Travel through time on the globe and pick a dinosaur to follow." },
  { icon: "☰", name: "Timeline", text: "When each family lived, and how they branch." },
  { icon: "✺", name: "Family tree", text: "Who is related to whom, down to the species." },
  { icon: "◎", name: "Field guide", text: "What lived where: pick any place on Earth." },
] as const;

/** The about dialog, over the app (which stays visible, dimmed). */
export function About({ onClose, onReplay }: { onClose: () => void; onReplay: () => void }) {
  const { data } = useStore();
  const genera = useMemo(() => Object.values(data.genera).reduce((n, fg) => n + fg.genera.length, 0), [data]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopImmediatePropagation(); onClose(); } };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);
  return (
    <div className={s.aboutBackdrop} onClick={onClose}>
      <div className={s.about} role="dialog" aria-modal="true" aria-labelledby="about-title" onClick={(e) => e.stopPropagation()}>
        <button className={s.aboutClose} onClick={onClose} aria-label="Close">✕</button>
        <h2 id="about-title" className={s.aboutTitle}>🦕 Deep Lineages</h2>
        <p className={s.aboutCaption}>Dinosaur families of the Mesozoic</p>
        <p className={s.aboutLede}>
          186 million years of dinosaurs, from the first ones to the asteroid, on maps of the world as it was. Every dot
          is a real fossil, placed where it lay when the animal was alive.
        </p>
        <p className={s.stats}>
          <span><b>{fNum(data.families.length)}</b> families</span>
          <span><b>{fNum(genera)}</b> genera</span>
          <span><b>{fNum(data.fossils.length)}</b> fossils</span>
        </p>
        <ul className={`${s.views} ${s.aboutViews}`}>
          {VIEWS.map((v) => (
            <li key={v.name}><span className={s.icon} aria-hidden>{v.icon}</span><b>{v.name}</b><span>{v.text}</span></li>
          ))}
        </ul>
        <p className={s.credits}>
          Inspired by Steve Brusatte’s <strong><i>The Rise and Fall of the Dinosaurs</i></strong>.<br />
          <strong>Data:</strong> <a href="https://paleobiodb.org" target="_blank" rel="noopener">Paleobiology Database</a> ·
          <a href="https://gwsdoc.gplates.org" target="_blank" rel="noopener"> PALEOMAP (C. R. Scotese)</a> via GPlates ·
          silhouettes from <a href="https://www.phylopic.org" target="_blank" rel="noopener">PhyloPic</a> ·
          texts from <a href="https://www.wikipedia.org" target="_blank" rel="noopener">Wikipedia</a>.
        </p>
        <div className={s.aboutActions}>
          <button className={s.start} onClick={onReplay} autoFocus>Back to the start</button>
          <button className={s.explore} onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
