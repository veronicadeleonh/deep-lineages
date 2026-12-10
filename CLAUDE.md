# CLAUDE.md

186 million years of dinosaurs on maps of the world as it was: 29 families, 531 genera, 7,043 PBDB fossils. Personal data project by Verónica De León Hernández (https://veronicadeleonh.de/), inspired by Steve Brusatte's *The Rise and Fall of the Dinosaurs*. Live: https://deep-lineages.vercel.app/

## Commands

```bash
# app
cd app && npm install
npm run dev         # http://localhost:5173
npm run build       # tsc + vite build -> app/dist/
npm run typecheck

# data pipeline (project root), only to rebuild data
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python scripts/build_families.py
.venv/bin/python scripts/build_genera.py
.venv/bin/python scripts/build_clades.py
.venv/bin/python scripts/build_relatives.py
.venv/bin/python scripts/build_timeline.py
.venv/bin/python scripts/build_paleomaps.py
```

Run the scripts in that order. API responses cache in `data/raw/api_cache/`; re-runs only fetch what's new.

## Stack

React + TypeScript + Vite, D3 (scales, shapes, projections), CSS Modules, three.js via react-globe.gl for the cover's globe (lazy-loaded with the cover). No backend: Vite serves `data/processed/` as the public folder, so app and pipeline share one copy of the data. Python + pandas for the pipeline. Sources: Paleobiology Database (main), PhyloPic, Wikipedia, PALEOMAP/GPlates, Natural Earth.

## Structure

- `app/src/components/` Cover, Timeline, TreeView, FieldGuide, FamilyPanel, About, Tokens/TokenLab…
- `app/src/story.ts` the ten chapters of the old time machine (not used since the new cover; kept to reuse)
- `data/raw/` untouched downloads · `data/processed/` app-ready JSON, paleomaps, silhouettes
- `scripts/` pipeline · `notebooks/` exploration · `prototype/` first plain HTML + D3 version, keep as is

## Data rules

- Families: per period, the top 2 by genera in each lineage (birds excluded, ≥3 genera), plus `ALWAYS`, minus `EXCLUDE`. No footprints or eggs.
- A genus keeps a PhyloPic silhouette only if it really is that genus (or an older name for it); otherwise use the family's, shown fainter.
- A fossil record isn't a lifespan: keep the fades before/after known fossils. Paleomaps are today's coastlines moved, not real ancient coastlines. Keep these caveats honest in the UI and README.

## Design tokens and accessibility

- Tokens: primitives + semantic roles with contrast per role, scales for type, weight, radius, shadow, border, spacing, z, motion and focus. The Tokens page and TokenLab show them live. Use the `design-tokens-system` skill.
- Accessibility was done in the first build sprint (after a week of building) and stays a requirement: timeline rows and the family tree are keyboard trees, keys 1–4 switch views, skip link, one focus ring (`--focus-width`), diet colors safe for color blindness (APCA checked), reduced motion, reflow at 320px and 200% zoom. The cover's timeline is a keyboard slider.
- Verónica runs Lighthouse, axe and WAVE herself. Explain each fix before making it (`wcag-audit-learning` skill).
- After UI changes run functional QA plus a separate visual pass (`visual-consistency-qa` skill).

## Decisions log

- PBDB is the main data source.
- TypeScript + CSS Modules, no Tailwind.
- Horizontal timeline at the center, family tree drawn inside it; the vertical version was dropped. Paleomaps support the timeline.
- One "followed" selection (moment, family or genus) travels across the four views: story, timeline, tree, map.
- The cover (the "Time machine" view) is a 3D globe on a dark theme (`.theme-dark`, only while it shows): continents of the moment, fossils within ±5 Myr as flat dots (click one to list what was found there), a wide timeline scrolled sideways under a fixed "now" line, marking where the fossil record is, and the genera of the moment, each opening a card. No welcome modal, no autoplay, no story chapters. The camera only moves when a dinosaur is chosen.
- 3D prototypes tried on branches: `proto/globe-3d` (the time machine on a globe) and `proto/deep-time` (time as depth, strata in a cylinder: dropped, it didn't read as a timeline).
- Where you are lives in the URL.
- Goal: a didactic, playful app like Volcano Explorer and Tracing Origins, not a pretty Tableau-style dashboard.
- Sizes (length/weight) left out until there's one scientific dataset with uncertainty.

## Working style

- Small, single-change steps. Verónica reviews, commits and pushes herself.
- README stays user-facing and in English; technical decisions go here.
