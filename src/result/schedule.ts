// Byggordning och tidslinje: vad som görs i vilken ordning och ungefär hur lång tid det tar.
// Tiderna är grova uppskattningar för en byggfirma med 2–3 personer på plats, räknade ur husets storlek.
import type { LayerId, LayerResult } from '../construction/types';
import { polygonArea } from '../model/geometry';
import { sortedFloors } from '../model/levels';
import { buildingFootprint } from '../model/rooms';
import type { House, PhaseOverride } from '../model/types';
import type { ResultLine } from './lines';

export interface Phase {
  id: string;
  name: string;
  /** Start i veckor från projektstart */
  start: number;
  weeks: number;
  /** Före byggstart (projektering och lov) */
  pre?: boolean;
  detail: string;
  /** Arbetsordningen från bygglagren som hör till fasen */
  steps: { layer: string; items: string[] }[];
  /** Den uträknade längden för en byggfirma (veckor) – innan egna ändringar */
  auto: number;
  /** Väntetid före fasen (veckor) */
  delay: number;
  /** Egen insats: vi gör fasen själva */
  own: boolean;
  /** Längden är ändrad för hand */
  custom: boolean;
}

/** Egen insats tar ungefär så här mycket längre tid (kvällar och helger, ovana) */
export const OWN_FACTOR = 2.5;

/** Datum för en tidpunkt i veckor efter projektstarten */
export function weekDate(start: string, weeks: number): Date {
  const d = new Date(start + 'T12:00:00');
  d.setDate(d.getDate() + Math.round(weeks * 7));
  return d;
}
export const fmtDate = (d: Date) => d.toLocaleDateString('sv-SE', { day: 'numeric', month: 'short', year: 'numeric' });

const qtyOf = (lines: ResultLine[], re: RegExp) => lines.filter((l) => re.test(l.item)).reduce((s, l) => s + l.qty, 0);
/** Arbetsdagar → veckor (5 dagar/vecka), avrundat till halva veckor, minst en halv */
const wk = (days: number) => Math.max(0.5, Math.round((days / 5) * 2) / 2);

export function buildSchedule(house: House, layers: Record<LayerId, LayerResult>, lines: ResultLine[]): { phases: Phase[]; buildWeeks: number; totalWeeks: number } {
  const floors = sortedFloors(house);
  const area = (f: (typeof floors)[number]) => buildingFootprint(f).outer.reduce((s, p) => s + Math.abs(polygonArea(p)), 0) / 1e6;
  const bta = floors.reduce((s, f) => s + area(f), 0);
  const ground = floors.length ? area(floors[0]) : 0;
  const roofA = qtyOf(lines, /^Råspont|^Takskiva/) || ground * 1.3;
  const facade = qtyOf(lines, /^Ytterpanel/);
  const openings = lines.filter((l) => l.section === 'komplettering' && /Fönster|dörr|Garageport/i.test(l.item)).reduce((s, l) => s + (l.unit === 'm²' ? l.qty / 1.5 : l.qty), 0);
  const wet = qtyOf(lines, /^Klinker/);
  const cellar = floors.some((f) => f.level < 0);
  const steps = (...ids: LayerId[]) => ids.filter((id) => layers[id].steps.length).map((id) => ({ layer: layers[id].title, items: layers[id].steps }));

  const phases: Phase[] = [];
  let t = 0;
  // Egna ändringar: längd, väntetid före och egen insats
  const ov = (id: string): PhaseOverride => house.schedule?.phases?.[id] ?? {};
  const push = (p: Omit<Phase, 'start' | 'auto' | 'delay' | 'own' | 'custom'>, start0 = t) => {
    const o = ov(p.id);
    const own = !!o.own && !p.pre;
    const weeks = o.weeks ?? (own ? Math.round(p.weeks * OWN_FACTOR * 2) / 2 : p.weeks);
    const delay = Math.max(0, o.delay ?? 0);
    const start = start0 + delay;
    phases.push({ ...p, weeks, start, auto: p.weeks, delay, own, custom: o.weeks !== undefined });
    t = Math.max(t, start + weeks);
    return start;
  };
  push({ id: 'projektering', name: 'Projektering', weeks: 6, pre: true, detail: 'Bygglovsritningar, nybyggnadskarta, konstruktör, energiberäkning och val av leverantörer.', steps: [] });
  push({ id: 'lov', name: 'Bygglov, tekniskt samråd och startbesked', weeks: 10, pre: true, detail: 'Kommunen ska besluta inom 10 veckor från komplett ansökan (kan förlängas). Tekniskt samråd och kontrollplan → startbesked.', steps: [] });
  const buildStart = t;
  push({ id: 'grund', name: cellar ? 'Markarbete, källare och grund' : 'Markarbete och grund', weeks: wk(8 + ground / 12 + (cellar ? 15 : 0)), detail: `Schakt, dränering, ${cellar ? 'källarväggar, ' : ''}isolering, armering och gjutning (ca ${Math.round(ground)} m²). Betongen behöver sedan torka.`, steps: steps('grund') });
  push({ id: 'stomme', name: 'Stomme och bjälklag', weeks: wk(10 + bta / 10), detail: `Syll, väggar, bjälklag och övervåningens väggar (ca ${Math.round(bta)} m² bruttoarea).`, steps: steps('stomme', 'bjalklag') });
  push({ id: 'tak', name: 'Tak, fönster och dörrar – tätt hus', weeks: wk(5 + roofA / 25 + openings / 3), detail: `Takstolar, råspont, papp och takbeläggning (ca ${Math.round(roofA)} m²), sedan fönster och ytterdörrar. Därefter är huset tätt och man kan arbeta inomhus.`, steps: steps('tak') });
  const inst = push({ id: 'installationer', name: 'Installationer i stommen (VA, el, ventilation)', weeks: wk(10 + bta / 12), detail: 'Rör, kanaler, elrör och dosor dras innan väggarna stängs. Besiktning av dolda installationer.', steps: steps('va', 'el', 'vent') });
  push({ id: 'fasad', name: 'Fasad', weeks: wk(3 + facade / 20), detail: `Läkt och ytterpanel (ca ${Math.round(facade)} m²), målning – görs samtidigt som installationerna.`, steps: [] }, inst);
  t = inst + phases.find((p) => p.id === 'installationer')!.weeks;
  push({ id: 'isolering', name: 'Isolering, ångspärr och gips', weeks: wk(5 + bta / 8), detail: 'Isolering, ångspärr (täthetsprovning innan den byggs in), installationsskikt och gips.', steps: [] });
  push({ id: 'vatrum', name: 'Våtrum', weeks: wk(8 + wet * 1.5), detail: 'Tätskikt (av behörigt företag), kakel och klinker, inklusive torktider.', steps: [] });
  push({ id: 'ytskikt', name: 'Ytskikt och snickerier', weeks: wk(10 + bta / 5), detail: 'Spackling och målning, golv, kök, innerdörrar, lister, trappa och garderober.', steps: [] });
  push({ id: 'slut', name: 'Slutinstallationer, besiktning och slutbesked', weeks: 2, detail: 'Porslin, armaturer, injustering av ventilation (OVK), slutbesiktning, slutsamråd och slutbesked – först därefter får huset tas i bruk.', steps: [] });
  return { phases, buildWeeks: t - buildStart, totalWeeks: t };
}
