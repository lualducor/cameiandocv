import { CITIES } from "./constants.ts";
import type { CvQuery, Seeker } from "./query.ts";
import type { Posting, Snapshot } from "./snapshot.ts";

// The one place rule: a posting in the CV's city, in its metropolitan area, or remote ranks above one elsewhere.
const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/\s+/g, " ").trim();

// Legal metropolitan areas; for cities without one (marked *), the neighbouring towns people commute from.
const METROS = [
  "bogota,soacha,chia,cota,cajica,funza,mosquera,madrid,facatativa,zipaquira,tocancipa,sopo,la calera,sibate,tenjo,tabio,gachancipa,bojaca,siberia,el rosal", // *
  "medellin,bello,itagui,envigado,sabaneta,la estrella,caldas,copacabana,girardota,barbosa",
  "cali,yumbo,jamundi,palmira,candelaria,puerto tejada,villa rica,florida,pradera", // *
  "barranquilla,soledad,malambo,galapa,puerto colombia",
  "bucaramanga,floridablanca,giron,piedecuesta",
  "pereira,dosquebradas,la virginia",
  "cucuta,villa del rosario,los patios,el zulia,san cayetano,puerto santander",
  "cartagena,turbaco,arjona,turbana", // *
  "manizales,villamaria,chinchina,neira,palestina", // *
  "armenia,calarca,circasia,la tebaida,montenegro", // *
  "valledupar,la paz,manaure,san diego,agustin codazzi",
  "santa marta,cienaga", // *
  "rionegro,marinilla,guarne,el carmen de viboral,la ceja,retiro,el retiro,el santuario", // *
  "duitama,sogamoso,paipa,nobsa,tibasosa", // *
  "girardot,flandes,ricaurte", // *
].map((s) => s.split(","));
const METRO_OF = new Map(METROS.flatMap((m) => m.map((t) => [t, m] as const)));

const town = (s: string) => fold(s).replace(/\bd\.? ?c\.?$/, "").replace(/^cartagena de indias$/, "cartagena").replace(/^santiago de cali$/, "cali").trim();
/** "Bogota, D.C., Colombia; Cali, Colombia" names two towns: the first part of each place. */
const townsOf = (location: string) => location.split(";").map((l) => town(l.split(",")[0])).filter(Boolean);
const areaOf = (t: string) => METRO_OF.get(t) ?? [t];
const TITLE_CITY = new RegExp(`(?<![a-z])(bogota|${CITIES})[^a-z]*$`);
/** Where the job is: the stated place, unless the title ends in a city far from it and names none of it. Some employers state their head office for every job ("Ayudante de logística Cali", Bogotá). */
function jobTowns(p: Posting): string[] {
  const stated = townsOf(p.location), title = fold(p.title), city = TITLE_CITY.exec(title)?.[1];
  return !city || stated.some((t) => areaOf(city).includes(t) || title.includes(t)) ? stated : [city];
}
const REMOTE = /\bremot[oea]\b|\bteletrabajo\b|\bhome office\b|\bdesde casa\b/;
const isRemote = (p: Posting) => REMOTE.test(fold(`${p.title} ${p.location}`)) && !/\bno (?:es )?remot/.test(fold(p.title));

const known = new WeakMap<Snapshot, Set<string>>();
function knownTowns(snap: Snapshot): Set<string> {
  let towns = known.get(snap);
  if (!towns) {
    towns = new Set([...METRO_OF.keys(), ...snap.postings.flatMap((p) => townsOf(p.location))].filter((t) => !/^(colombia|latin america)$/.test(t)));
    known.set(snap, towns);
  }
  return towns;
}

/** The CV's town: the query's reading if it is a town of this list, else the first header line with a part that is one ("Cali - Colombia", "Ciudad: Pasto"). */
export function cityOf(cv: string, query: CvQuery, snap: Snapshot): string | null {
  if (query.abroad) return null;
  const towns = knownTowns(snap);
  if (query.city && towns.has(town(query.city))) return town(query.city);
  for (const line of cv.split("\n").filter((l) => l.trim()).slice(0, 8)) {
    for (const part of line.split(/[,|/·•:()]| [-–—] /)) if (towns.has(town(part))) return town(part);
  }
  return null;
}

// Whether the person can work there. A CV with no town prefers nothing; a CV from abroad can only work remotely.
function workable(p: Posting, cv: Seeker): boolean {
  if (isRemote(p)) return true;
  if (!cv.city) return !cv.abroad;
  const area = areaOf(cv.city);
  return jobTowns(p).some((t) => area.includes(t));
}

/** The same rule as a grade: 2 workable, 1 another place in Colombia, 0 not remote and the CV is from abroad. */
export const placeGrade = (p: Posting, cv: Seeker): number => (workable(p, cv) ? 2 : cv.abroad ? 0 : 1);

/** Workable postings first; inside each half the order given is kept. */
export const placeFirst = (postings: Posting[], cv: Seeker): Posting[] => [...postings.filter((p) => workable(p, cv)), ...postings.filter((p) => !workable(p, cv))];
