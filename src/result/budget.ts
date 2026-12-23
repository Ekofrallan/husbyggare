// Hela budgeten och månadskostnaden: tomt, lagfart, pantbrev, avgifter, anslutningar och reserv utöver
// själva bygget, och vad lånet och driften kostar per månad. Förslagen är ungefärliga belopp för 2026 –
// varje belopp går att ändra (sparas i house.budget).
import { ownUseShare, solarYield } from '../model/solar';
import { chimneys } from '../model/chimney';
import type { BudgetSettings, House } from '../model/types';
import type { CostSummary } from './prices';

/** Regler för bolån och skatter (2026) */
export const RULES = {
  /** Stämpelskatt för lagfart (privatperson) och expeditionsavgift */
  deedTax: 0.015,
  deedFee: 825,
  /** Stämpelskatt för nya pantbrev och expeditionsavgift */
  mortgageTax: 0.02,
  mortgageFee: 375,
  /** Bolånetak sedan 1 april 2026: högst 90 % av värdet, alltså minst 10 % kontantinsats */
  maxLtv: 0.9,
  /** Ränteavdrag: 30 % av räntan upp till 100 000 kr per år, 21 % på det som är över */
  deduction: 0.3,
  deductionHigh: 0.21,
  deductionLimit: 100000,
};

export const BUDGET_DEFAULTS = { reserve: 10, rate: 3.5, elPrice: 1.6, districtPrice: 1.0, householdKwh: 4500, solarSell: 0.5 };

export interface BudgetItem {
  id: string;
  label: string;
  hint: string;
  /** Beloppet som räknas (eget eller förslag), 0 om posten är bortvald */
  amount: number;
  /** Förslaget */
  suggested: number;
  /** Användaren har skrivit ett eget belopp */
  own: boolean;
  /** Räknas fram och går inte att skriva in (lagfart, pantbrev, ränta under bygget, reserv) */
  computed: boolean;
  /** Bortvald */
  off: boolean;
  /** Går att välja bort */
  optional: boolean;
}

export interface RunItem {
  id: string;
  label: string;
  hint: string;
  /** Kronor per år */
  year: number;
  own: boolean;
}

export interface Budget {
  items: BudgetItem[];
  total: number;
  cash: number;
  minCash: number;
  loan: number;
  value: number;
  /** Belåningsgrad (0–1) */
  ltv: number;
  /** Amorteringskrav i procent av lånet per år */
  amortPct: number;
  rate: number;
  /** Per månad */
  interest: number;
  deduction: number;
  amort: number;
  run: RunItem[];
  runMonth: number;
  /** Per månad: ränta efter avdrag + amortering + drift */
  month: number;
  /** Per månad utan amortering (amorteringen är ett sparande) */
  monthNoAmort: number;
  /** Köpt energi per år, kWh (solel man använder själv är borträknad) */
  kwh: number;
  /** Solel per år: totalt, använt själv och sålt (kWh), och andelen man använder själv (0–1) */
  solar: { made: number; used: number; sold: number; share: number; suggested: number } | null;
}

/** Amorteringskravet: 2 % över 70 % belåning, 1 % över 50 % */
export const amortRule = (ltv: number) => (ltv > 0.7 ? 2 : ltv > 0.5 ? 1 : 0);

/** Ränteavdrag per år för en årlig räntekostnad */
export const interestDeduction = (yearInterest: number) =>
  Math.min(yearInterest, RULES.deductionLimit) * RULES.deduction + Math.max(0, yearInterest - RULES.deductionLimit) * RULES.deductionHigh;

const round = (n: number, to = 1000) => Math.ceil(n / to) * to;

interface Ctx {
  house: House;
  cost: CostSummary;
  energy?: { heat: number; el: number; atemp: number; system: string };
  buildWeeks: number;
  area: number;
}

/** Engångsposter med förslag. "Huset" och de framräknade posterna fylls i av budget(). */
const FIXED: { id: string; label: string; hint: string; def: number; optional?: boolean }[] = [
  { id: 'projektering', label: 'Arkitekt och konstruktör', hint: 'Bygglovsritningar, konstruktionsritningar och energiberäkning. Ingår ofta i ett typhus.', def: 60000, optional: true },
  { id: 'karta', label: 'Nybyggnadskarta, utstakning och lägeskontroll', hint: 'Från kommunen eller en mätfirma. Nybyggnadskartan behövs till bygglovet.', def: 25000 },
  { id: 'bygglov', label: 'Bygglov och startbesked', hint: 'Kommunens avgift. Varierar mycket, ofta 25 000–60 000 kr för en villa.', def: 40000 },
  { id: 'ka', label: 'Kontrollansvarig (KA)', hint: 'Certifierad KA som följer bygget, från tekniskt samråd till slutsamråd.', def: 35000 },
  { id: 'va', label: 'Anslutning vatten och avlopp', hint: 'Kommunens anslutningsavgift, ofta 150 000–300 000 kr. Enskild brunn och eget avlopp kostar ungefär lika mycket.', def: 200000 },
  { id: 'el', label: 'Anslutning el', hint: 'Elnätsbolagets avgift för servisen, beror på säkring och avstånd.', def: 35000 },
  { id: 'fiber', label: 'Fiber', hint: 'Anslutning till bredband, om det finns i området.', def: 20000, optional: true },
  { id: 'byggstrom', label: 'Byggström, bodar och försäkring under bygget', hint: 'Byggskåp med el, byggtoalett, container och byggförsäkring.', def: 30000 },
  { id: 'tradgard', label: 'Trädgård, staket och uppfart utöver kalkylen', hint: 'Det som inte redan finns i kalkylen, till exempel gräsmatta, plantering och brevlåda.', def: 50000, optional: true },
  { id: 'inflytt', label: 'Vitvaror, flytt och det sista', hint: 'Vitvaror om de inte ingår i köket, gardiner, lampor, flytt.', def: 60000, optional: true },
];

/** Driftposter per år med förslag. Energin räknas från husets energiberäkning. */
const RUN: { id: string; label: string; hint: string; def: (c: Ctx) => number }[] = [
  { id: 'natavgift', label: 'Elnät, fast avgift', hint: 'Abonnemanget för elnätet (säkring 20–25 A).', def: () => 5500 },
  { id: 'vatten', label: 'Vatten och avlopp', hint: 'Kommunens brukningsavgift för en villa.', def: () => 8000 },
  { id: 'sopor', label: 'Sophämtning', hint: 'Kommunens avfallsavgift.', def: () => 3500 },
  { id: 'forsakring', label: 'Villaförsäkring', hint: 'Villa- och hemförsäkring.', def: () => 6000 },
  { id: 'sotning', label: 'Sotning och brandskyddskontroll', hint: 'För eldstaden och skorstenen.', def: (c) => (chimneys(c.house).length ? 1200 : 0) },
  { id: 'underhall', label: 'Sparande till underhåll', hint: 'Ett nytt hus behöver lite, men målning, vitvaror och tak kommer så småningom. Ungefär 100 kr per m² och år.', def: (c) => round(c.area * 100, 500) },
  { id: 'fastighetsavgift', label: 'Fastighetsavgift', hint: 'Nybyggda bostäder har ingen fastighetsavgift de första 15 åren.', def: () => 0 },
];

export function budget(c: Ctx): Budget {
  const b: BudgetSettings = c.house.budget ?? {};
  const off = b.off ?? {};
  const own = b.items ?? {};
  const rate = b.rate ?? BUDGET_DEFAULTS.rate;
  const plot = b.plotPrice ?? 0;
  const reservePct = b.reserve ?? BUDGET_DEFAULTS.reserve;
  const items: BudgetItem[] = [];
  const add = (id: string, label: string, hint: string, suggested: number, opt: { computed?: boolean; optional?: boolean } = {}) => {
    const isOwn = !opt.computed && own[id] != null;
    const isOff = !!opt.optional && !!off[id];
    const item = { id, label, hint, suggested, own: isOwn, computed: !!opt.computed, off: isOff, optional: !!opt.optional, amount: isOff ? 0 : isOwn ? own[id] : suggested };
    items.push(item);
    return item;
  };
  add('hus', 'Huset enligt kalkylen', 'Material och arbete från fliken Kostnad, med era egna priser och rader.', c.cost.total, { computed: true });
  add('tomt', 'Tomten', 'Köpeskillingen för tomten. Skriv in priset.', plot, { computed: true });
  add('lagfart', 'Lagfart', `${(RULES.deedTax * 100).toString().replace('.', ',')} % av tomtens pris + ${RULES.deedFee} kr till Lantmäteriet.`, plot > 0 ? Math.round(plot * RULES.deedTax + RULES.deedFee) : 0, { computed: true });
  for (const f of FIXED) add(f.id, f.label, f.hint, f.def, { optional: f.optional });
  const base = items.reduce((s, i) => s + i.amount, 0);
  const reserveBase = base - plot - (items.find((i) => i.id === 'lagfart')?.amount ?? 0);
  const reserve = add('reserv', 'Reserv för det oväntade', `${reservePct} % av bygget och avgifterna. Kalkylens osäkerhet (± ${c.cost.margin} %) ligger utöver.`, Math.round((reserveBase * reservePct) / 100), { computed: true });
  // Pantbrev och ränta under byggtiden beror på lånet, som beror på totalen – räkna några varv
  const deeds = add('pantbrev', 'Pantbrev', `${RULES.mortgageTax * 100} % av lånet som inte redan har pantbrev + ${RULES.mortgageFee} kr.`, 0, { computed: true });
  const credit = add('byggkreditiv', 'Ränta under byggtiden', 'Byggkreditivet betalas ut i takt med bygget, så i snitt är ungefär halva lånet uttaget. Räntan går ofta att lägga på lånet.', 0, { computed: true });
  void reserve;
  let total = 0, loan = 0, cash = 0, minCash = 0, value = 0;
  for (let k = 0; k < 4; k++) {
    total = items.reduce((s, i) => s + i.amount, 0);
    value = b.value ?? total;
    minCash = round(Math.max(0, total - value * RULES.maxLtv), 10000);
    cash = b.cash ?? minCash;
    loan = Math.max(0, total - cash);
    deeds.suggested = deeds.amount = loan > (b.oldDeeds ?? 0) ? Math.round((loan - (b.oldDeeds ?? 0)) * RULES.mortgageTax + RULES.mortgageFee) : 0;
    credit.suggested = credit.amount = Math.round((loan * (rate / 100) * (c.buildWeeks / 52)) / 2);
  }
  total = items.reduce((s, i) => s + i.amount, 0);
  value = b.value ?? total;
  minCash = round(Math.max(0, total - value * RULES.maxLtv), 10000);
  cash = b.cash ?? minCash;
  loan = Math.max(0, total - cash);
  const ltv = value > 0 ? loan / value : 0;
  const amortPct = amortRule(ltv);
  const yearInterest = (loan * rate) / 100;
  const interest = yearInterest / 12;
  const deduction = interestDeduction(yearInterest) / 12;
  const amort = (loan * amortPct) / 100 / 12;

  // Drift
  const runOwn = b.run ?? {};
  const elPrice = b.elPrice ?? BUDGET_DEFAULTS.elPrice;
  const hh = b.householdKwh ?? BUDGET_DEFAULTS.householdKwh;
  const district = c.energy?.system === 'fjarrvarme';
  const heatKwh = c.energy?.heat ?? 0;
  const fanKwh = c.energy?.el ?? 0;
  const run: RunItem[] = [];
  const heatCost = heatKwh * (district ? BUDGET_DEFAULTS.districtPrice : elPrice) + (district ? 0 : fanKwh * elPrice);
  run.push({
    id: 'varme',
    label: district ? 'Fjärrvärme (värme och varmvatten)' : 'El till värme, varmvatten och ventilation',
    hint: `Från energiberäkningen: ca ${Math.round(heatKwh + (district ? 0 : fanKwh)).toLocaleString('sv-SE')} kWh per år${district ? ' à ca 1 kr' : ''}.`,
    year: runOwn.varme ?? Math.round(heatCost),
    own: runOwn.varme != null,
  });
  run.push({
    id: 'hushallsel',
    label: 'Hushållsel',
    hint: `${hh.toLocaleString('sv-SE')} kWh per år till lampor, spis, vitvaror och elektronik${district ? ', och fläktar och pumpar' : ''}.`,
    year: runOwn.hushallsel ?? Math.round((hh + (district ? fanKwh : 0)) * elPrice),
    own: runOwn.hushallsel != null,
  });
  // Solceller: el man slipper köpa, och överskott man säljer
  const made = solarYield(c.house).year;
  let solar: Budget['solar'] = null;
  if (made > 0) {
    const need = hh + fanKwh + (district ? 0 : heatKwh);
    const suggested = ownUseShare(made, need);
    const share = Math.min(b.solarOwn != null ? b.solarOwn / 100 : suggested, need / made);
    const used = made * share;
    solar = { made, used, sold: made - used, share, suggested };
    const sell = b.solarSell ?? BUDGET_DEFAULTS.solarSell;
    const n = (v: number) => (Math.round(v / 10) * 10).toLocaleString('sv-SE');
    run.push({
      id: 'solel',
      label: 'Solceller, minskar elkostnaden',
      hint: `Ger ca ${n(made)} kWh per år. Ni använder ca ${n(used)} kWh själva och säljer resten för ${sell.toFixed(2).replace('.', ',')} kr per kWh.`,
      year: -Math.round(used * elPrice + (made - used) * sell),
      own: false,
    });
  }
  for (const r of RUN) {
    const year = runOwn[r.id] ?? r.def(c);
    // Sotning bara när huset har en eldstad
    if (r.id === 'sotning' && !year) continue;
    run.push({ id: r.id, label: r.label, hint: r.hint, year, own: runOwn[r.id] != null });
  }
  const runMonth = run.reduce((s, r) => s + r.year, 0) / 12;
  const month = interest - deduction + amort + runMonth;
  return {
    items,
    total,
    cash,
    minCash,
    loan,
    value,
    ltv,
    amortPct,
    rate,
    interest,
    deduction,
    amort,
    run,
    runMonth,
    month,
    monthNoAmort: month - amort,
    kwh: heatKwh + fanKwh + hh - (solar?.used ?? 0),
    solar,
  };
}
