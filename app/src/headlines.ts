import { groupOf } from "./constants";
import { fMa } from "./format";
import type { AppData, Family, Genus } from "./types";

/* The sentence under each chapter's question: about the dinosaur you follow, or about all of them. */

const periodAt = (data: AppData, ma: number) => data.periods.find((p) => ma <= p.start && ma >= p.end)?.name;
const list = (xs: string[]) => xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;

export function whenLine(data: AppData, fam?: Family, g?: Genus) {
  if (!fam) return "29 families over 186 million years, from the first dinosaurs to the asteroid.";
  const [a, b] = (g ?? fam).range_ma;
  const pa = periodAt(data, a), pb = periodAt(data, b + 0.01);
  const span = pa === pb ? `the ${pa}` : `the ${pa} to the ${pb}`;
  return `From ${fMa(a)} to ${fMa(b)} million years ago: ${span}, about ${fMa(Math.round(a - b))} million years on record.`;
}

export function relativesLine(data: AppData, fam?: Family, g?: Genus) {
  if (!fam) return "Three great lineages: theropods, sauropodomorphs and ornithischians.";
  const lin = groupOf(fam)?.label.toLowerCase();
  const n = data.genera[fam.family]?.genera.length ?? fam.n_genera;
  if (g) return `One of ${n} genera of ${fam.family}${lin ? `, among the ${lin}` : ""}.`;
  return `${n} genera${lin ? `, on the ${lin.replace(/s$/, "")} branch` : ""}.`;
}

export function whereLine(fam?: Family, g?: Genus) {
  if (!fam) return "Where the fossils were found, on today's map.";
  const cs = Object.entries((g ?? fam).continents).sort((p, q) => q[1] - p[1]).map(([c]) => c);
  if (!cs.length) return "No fossil sites on record.";
  if (cs.length === 1) return `Only in ${cs[0]}.`;
  return `Mostly in ${cs[0]}, also ${list(cs.slice(1, 4))}.`;
}
