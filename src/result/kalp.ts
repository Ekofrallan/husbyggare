// Bankens kalkyl "kvar att leva på": räcker inkomsterna till levnadskostnaderna och huset om räntan
// skulle bli högre (kalkylränta)? Och hur stort lån brukar banken gå med på (skuldkvot)?
// Skatten uppskattas med 2026 års regler; schablonerna är ungefärliga och varje bank har egna.
import type { KalpSettings } from '../model/types';
import type { Budget } from './budget';

export const KALP_DEFAULTS = {
  adults: 2,
  children: 0,
  cars: 1,
  /** Genomsnittlig kommunalskatt 2026 */
  tax: 32.38,
  /** Kalkylränta: bankerna räknar ofta med 6–8 % */
  stress: 7,
  /** Levnadskostnader per månad utan boende (ungefär som bankernas schabloner, byggda på Konsumentverket) */
  adult1: 10000,
  adult2: 7500,
  child: 3800,
  car: 3500,
  /** Skuldkvot som många banker ser som en övre gräns */
  maxDti: 5.5,
};

/** Prisbasbelopp och skiktgräns 2026 */
const PBB = 59200;
const SKIKT = 643000;
const JSA_MAX = 53147;

/** Ungefärlig skatt per år för en lön (anställd under 66 år) */
export function yearTax(gross: number, kommun: number): number {
  const ki = kommun / 100;
  const x = gross / PBB;
  // Grundavdrag
  let ga = x <= 0.99 ? 0.423 : x <= 2.72 ? 0.423 + 0.2 * (x - 0.99) : x <= 3.11 ? 0.77 : x <= 7.88 ? 0.77 - 0.1 * (x - 3.11) : 0.293;
  ga = Math.min(gross, Math.ceil((ga * PBB) / 100) * 100);
  const taxable = Math.max(0, gross - ga);
  // Jobbskatteavdrag: 2025 års formel, förstärkt 2026 (högsta beloppet höjdes från 47 923 till 53 147 kr)
  const base = x <= 0.91 ? gross : x <= 3.24 ? 0.91 * PBB + 0.3874 * (gross - 0.91 * PBB) : x <= 8.08 ? 1.813 * PBB + 0.251 * (gross - 3.24 * PBB) : 3.027 * PBB;
  const jsa = Math.max(0, Math.min((base - ga) * ki * (JSA_MAX / 47923), JSA_MAX));
  const kommunal = taxable * ki;
  const statlig = Math.max(0, taxable - SKIKT) * 0.2;
  // Begravningsavgift (snitt) och public service-avgift
  const fees = gross * 0.0029 + Math.min(taxable * 0.01, 1249);
  return Math.max(0, kommunal - Math.min(jsa, kommunal) + statlig + fees);
}

/** Ungefärlig nettolön per månad */
export const netMonth = (grossMonth: number, kommun: number) => grossMonth - yearTax(grossMonth * 12, kommun) / 12;

/** Barnbidrag 1 250 kr per barn och flerbarnstillägg (kr per månad) */
export const childBenefit = (n: number) => n * 1250 + ([0, 0, 150, 730, 1740, 2990][n] ?? 2990 + (n - 5) * 1250);

export interface Kalp {
  benefit: number;
  adults: number;
  children: number;
  cars: number;
  gross: number[];
  net: number[];
  netOwn: boolean[];
  income: number;
  living: number;
  livingOwn: boolean;
  stress: number;
  /** Per månad med kalkylräntan */
  interest: number;
  deduction: number;
  amort: number;
  drift: number;
  other: number;
  /** Kvar efter allt (kr per månad) */
  left: number;
  /** Lån och skuldkvot */
  loan: number;
  debt: number;
  dti: number;
  /** Ungefär största lån som går ihop med kalkylen och med skuldkvoten */
  maxKalp: number;
  maxDti: number;
  tax: number;
}

/** Ränteavdrag per år: 30 % upp till 100 000 kr ränta, 21 % på resten */
const deductionYear = (interest: number) => Math.min(interest, 100000) * 0.3 + Math.max(0, interest - 100000) * 0.21;

export function kalp(b: Budget, s: KalpSettings = {}): Kalp {
  const adults = Math.max(1, Math.min(2, s.adults ?? KALP_DEFAULTS.adults));
  const children = s.children ?? KALP_DEFAULTS.children;
  const cars = s.cars ?? KALP_DEFAULTS.cars;
  const tax = s.tax ?? KALP_DEFAULTS.tax;
  const stress = s.stress ?? KALP_DEFAULTS.stress;
  const gross = Array.from({ length: adults }, (_, i) => s.gross?.[i] ?? 0);
  const netOwn = gross.map((_, i) => s.net?.[i] != null);
  const net = gross.map((g, i) => s.net?.[i] ?? Math.round(netMonth(g, tax)));
  const benefit = childBenefit(children);
  const income = net.reduce((a, n) => a + n, 0) + benefit;
  const D = KALP_DEFAULTS;
  const livingDef = D.adult1 + (adults > 1 ? D.adult2 : 0) + children * D.child + cars * D.car;
  const living = s.living ?? livingDef;
  const loan = b.loan;
  const yearInterest = (loan * stress) / 100;
  const interest = yearInterest / 12;
  const deduction = deductionYear(yearInterest) / 12;
  const amort = b.amort;
  // Driften utan hushållsel och vatten – de ingår redan i levnadskostnaderna. Solelen räknas inte heller,
  // för banken brukar inte räkna med den.
  const drift = b.run.filter((r) => r.id !== 'hushallsel' && r.id !== 'vatten' && r.id !== 'solel').reduce((a, r) => a + r.year, 0) / 12;
  const other = s.otherMonth ?? 0;
  const left = income - living - (interest - deduction) - amort - drift - other;
  const debt = loan + (s.otherDebt ?? 0);
  const grossYear = gross.reduce((a, g) => a + g, 0) * 12;
  const dti = grossYear > 0 ? debt / grossYear : 0;
  // Största lån: det som blir över före bolånet räcker till ränta efter avdrag och amortering
  const room = income - living - drift - other;
  const perKr = ((stress / 100) * 0.7 + b.amortPct / 100) / 12;
  const maxKalp = Math.max(0, room / perKr);
  const maxDti = Math.max(0, grossYear * D.maxDti - (s.otherDebt ?? 0));
  return { benefit, adults, children, cars, gross, net, netOwn, income, living, livingOwn: s.living != null, stress, interest, deduction, amort, drift, other, left, loan, debt, dti, maxKalp, maxDti, tax };
}
