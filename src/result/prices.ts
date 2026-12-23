// À-priser för kostnadskalkylen. Ungefärliga svenska priser 2026 i kronor per enhet INKL. moms,
// tänkta som en första uppskattning för ett småhus – inte offerter. Material och arbete hålls isär så att
// man ser vad man sparar på egen insats. Egna priser sparas i husfilen (house.cost.prices).
import type { House, PriceOverride, CostExtra } from '../model/types';
import type { ResultLine } from './lines';

export interface Price {
  mat: number;
  arb: number;
}

/** Regel: mönster mot "grupp material" (och eventuellt enhet) → pris per enhet */
type Rule = [RegExp, number, number, string?];

// Ordningen spelar roll: första regeln som passar gäller (mer specifika först).
const RULES: Rule[] = [
  // Namn som annars skulle fångas av en bredare regel
  [/^Solpaneler/i, 2900, 1500],
  [/^Växelriktare, kablar/i, 28000, 18000],
  // Balkong
  [/^Balkong: golvbrädor/i, 350, 450],
  [/^Balkong: golvregel/i, 90, 70],
  [/^Balkong: bärlina/i, 180, 250],
  [/^Balkong: bärbalk/i, 900, 400],
  [/^Balkong: stolpe/i, 400, 300],
  [/^Balkong: genomföring/i, 400, 900],
  [/^Balkong: räcke .* spjälor/i, 1200, 700],
  [/^Balkong: räcke .* glas/i, 3500, 1000],
  [/^Balkong: plåtbeslag/i, 200, 300],
  // Häll med inbyggd fläkt
  [/^Häll med inbyggd fläkt/i, 17000, 1500],
  [/^Kolfilter till hällfläkt/i, 2000, 500],
  [/^Hällfläktens kanal, platt/i, 500, 400],
  [/^Hällfläktens kanal: böjar/i, 500, 150],
  [/^Fasadgaller med backspjäll/i, 1500, 1500],
  // Uppfart
  [/^Uppfart grus/i, 300, 250],
  [/^Uppfart asfalt/i, 450, 400],
  [/^Kantsten i betong eller granit/i, 250, 300],
  [/^Plantering i rondellens ö/i, 120, 80],
  [/^Gång\/uteplats av betongplattor/i, 450, 500],
  [/^Staket av trä med spjälor/i, 450, 400],
  [/^Gräsmatta: matjord/i, 90, 60],
  [/^Rabatt: planteringsjord/i, 250, 150],
  [/^Lövträd, ca/i, 2500, 800],
  [/^Fruktträd$/i, 900, 400],
  [/^Barrträd\/gran/i, 1200, 500],
  [/^Buske \(stor\)/i, 350, 120],
  [/^Buske \(liten\)/i, 120, 50],
  [/^Häckplantor/i, 300, 200],
  [/^Perenner\/blommor/i, 350, 100],
  // Eldstad och skorsten
  [/^Braskamin/i, 25000, 6000],
  [/^Kakelugn/i, 90000, 20000],
  [/^Öppen spis/i, 45000, 30000],
  [/^Isolerad stålskorsten/i, 4500, 1200],
  [/^Murad skorsten/i, 6000, 4000],
  [/^Takgenomföring för skorsten/i, 3500, 2500],
  [/^Taksäkerhet vid skorsten/i, 6000, 3000],
  [/^Bygganmälan och besiktning av eldstad/i, 0, 4500],
  [/^Växling och brandskyddad genomföring för skorsten/i, 2500, 3500],
  // Öppen trappa
  [/^Trappa, öppen/i, 15000, 12000],
  [/Vangstycken limträ/i, 900, 400],
  [/Vangstycken stål/i, 1800, 600],
  [/Mittbalk limträ/i, 1500, 500],
  [/Mittbalk stål/i, 2500, 700],
  [/^Plansteg/i, 1200, 400],
  [/^Sättsteg/i, 400, 200],
  [/^Stolpe under vilplan/i, 1500, 800],
  [/^Infästning av vangstycke/i, 800, 1000],
  // Spiraltrappa
  [/^Spiraltrappa:/i, 38000, 9000],
  [/^Fotplatta och infästning av mittstolpe/i, 800, 1200],
  // Svävande trappa (räcke ingår i trappraden)
  [/^Trappa, svävande/i, 18000, 15000],
  [/^Extra reglar och kortlingar/i, 25, 40],
  [/^Plywood 18 mm bakom gipset/i, 160, 120],
  [/^Stålprofil UPE/i, 900, 500],
  [/^Stålkonsol för plansteg/i, 600, 300],
  // Bjälklag med bjälkar åt olika håll
  [/^Limträbalk 115/i, 1600, 600, 'm'],
  [/^Balksko/i, 60, 40],
  [/^Växel och dubbla bjälkar/i, 950, 450, 'm'],
  // Källare
  [/^Spont/i, 900, 600, 'm²'],
  [/^Bortforsling av schaktmassor/i, 250, 100, 'm³'],
  [/^Fyllning med egna schaktmassor/i, 0, 120, 'm³'],
  [/^Inköpt fyllnadsmaterial/i, 300, 150, 'm³'],
  [/^Slänter 1:2: matjord/i, 60, 40, 'm²'],
  [/^Återfyllning/i, 350, 200, 'm³'],
  [/^Källarväggselement/i, 1400, 400, 'm²'],
  [/^Kranhyra/i, 0, 18000],
  [/^Lättklinkerblock/i, 60, 70, 'st'],
  [/^Murbruk/i, 150, 0],
  [/^Murfor/i, 15, 10],
  [/^Grundputs/i, 120, 250],
  [/^Isolering källarvägg/i, 260, 80, 'm²'],
  [/^Spolbrunn/i, 1800, 1500],
  [/^Pumpbrunn/i, 9000, 6000],
  [/^Fogband/i, 120, 80],
  [/^Radonduk|^Radonskydd/i, 60, 40],
  [/^Massiv vägg vid trappan/i, 1400, 600],
  [/^Dold infästning per plansteg/i, 350, 450],
  [/Garagegolv/i, 250, 300, 'm²'],
  [/Kabel 5G/i, 30, 30],
  [/Kilrännor/i, 3000, 4000],
  [/Lösull/i, 450, 250, 'm³'],
  [/Armering \(uppskattning/i, 15, 8, 'kg'],
  [/Fuktskydd/i, 150, 150],
  [/dränerande skiva/i, 200, 100],
  // Grund och mark
  [/Schakt|avtorvning/i, 120, 180],
  [/Markduk|geotextil/i, 15, 10],
  [/fyllning runt dränrör/i, 400, 200],
  [/Dränrör/i, 60, 80],
  [/makadam/i, 450, 250],
  [/Kantelement/i, 450, 150],
  [/300 mm/i, 270, 60, 'm²'],
  [/Cellplast|EPS/i, 90, 25, 'm²'],
  [/Formsättning/i, 120, 350, 'm²'],
  [/Förstärkt platta/i, 350, 300, 'm'],
  [/Betong/i, 1900, 900, 'm³'],
  [/Armeringsnät/i, 450, 100],
  [/Kantarmering/i, 15, 10],
  [/Distanser/i, 3, 1],
  [/Extra armering/i, 40, 20],
  // Stomme
  [/Avväxlingsbalk/i, 600, 500],
  [/Limträbalk 90/i, 2500, 800],
  [/Räcke 1,1/i, 3500, 1000],
  [/Syllisolering/i, 10, 5],
  [/Gavelregel/i, 150, 100],
  [/Sned syll/i, 50, 40],
  [/innervägg upp till innertaket/i, 80, 80],
  [/Installationsskikt regel/i, 15, 20],
  [/Regel 45 ?[×x] ?195/i, 55, 35],
  [/Regel 45 ?[×x] ?(145|120)/i, 42, 32],
  [/Regel 45 ?[×x] ?95/i, 28, 30],
  [/Regel 45 ?[×x] ?70/i, 22, 30],
  [/Ytterpanel/i, 280, 300],
  [/Spikläkt/i, 12, 10],
  [/Vindskydd \(väv\)/i, 25, 20],
  [/Vindskydd/i, 90, 60],
  [/Mineralull 400|lösull/i, 330, 60],
  [/Mineralull (195|220)/i, 160, 40],
  [/Mineralull 170/i, 140, 40],
  [/Mineralull 145/i, 120, 40],
  [/Mineralull (95|70)/i, 60, 30],
  [/Mineralull 45/i, 45, 25],
  [/Mineralull/i, 120, 40],
  [/Ångspärr \+ glespanel \+ gips/i, 230, 350],
  [/Ångspärr/i, 12, 20],
  [/Glespanel\/akustikprofil/i, 180, 250],
  [/Våtrumsskivor/i, 250, 250],
  [/Gipsskiva/i, 70, 150],
  [/Stolpe limträ/i, 1500, 800],
  [/Bärlina/i, 600, 400],
  [/Spik, skruv/i, 250, 0],
  // Bjälklag
  [/Golvbjälke I-balk 400/i, 4500, 1200],
  [/Golvbjälke I-balk/i, 3000, 900],
  [/Golvbjälke/i, 600, 400],
  [/Kantbalk/i, 150, 80],
  [/Golvspånskiva/i, 180, 120],
  // Tak
  [/Sparrfäst|takstolsfäst|beslag/i, 40, 30],
  [/takpapp eller takduk/i, 250, 250],
  [/varmtak/i, 450, 150],
  [/Takbrunn/i, 3000, 2000],
  [/Ränndalsplåt/i, 350, 300],
  [/Ränndalsbalk/i, 2500, 1500],
  [/Saxtakstol/i, 3200, 800],
  [/Takstol/i, 2500, 700],
  [/Släpsparr/i, 700, 400],
  [/Takbjälke|sparr/i, 1500, 600],
  [/^Avväxling/i, 60, 250],
  [/^Ljusschakt/i, 450, 900],
  [/Nockbalk stål/i, 2500, 1000],
  [/Nockbalk/i, 1500, 700],
  [/Pelare/i, 4000, 2000],
  [/Vindavstyvning|stagning/i, 30, 30],
  [/Råspont|plywood/i, 160, 120],
  [/Underlagspapp|underlagsduk/i, 60, 60],
  [/Ströläkt/i, 10, 10],
  [/Bärläkt/i, 10, 12],
  [/Nock- och valmpannor/i, 60, 40],
  [/pannor/i, 14, 10, 'st'],
  [/falsad plåt|^Plåt$/i, 450, 450, 'm²'],
  [/papp/i, 250, 250, 'm²'],
  [/Hängränna/i, 200, 150],
  [/Rännkrok/i, 50, 30],
  [/Stuprör/i, 180, 120],
  [/Vindskivor/i, 80, 120],
  [/Takstege|nockräcke/i, 12000, 4000],
  // VA
  [/Avloppsrör PP 110/i, 120, 250],
  [/Avloppsrör PP 75/i, 80, 200],
  [/Avloppsrör PP/i, 50, 180],
  [/Böjar och grenrör/i, 80, 50],
  [/Golvbrunn/i, 2500, 2500],
  [/Luftningsledning/i, 300, 500],
  [/Rensbrunn/i, 3500, 2500],
  [/Rör-i-rör/i, 45, 120],
  [/Väggdosor/i, 350, 300],
  [/Fördelarskåp/i, 6000, 3000],
  [/Varmvattenberedare/i, 15000, 5000],
  [/Vattenmätare/i, 3000, 2500],
  [/Servisledning/i, 250, 400],
  [/Blandare/i, 2500, 1200],
  [/Tätskikt.*golv/i, 350, 600],
  [/Tätskikt/i, 300, 500],
  [/Dagvattenledning/i, 120, 350],
  [/Dagvattenbrunn|sandfång/i, 3500, 2500],
  // El
  [/Elcentral/i, 8000, 6000],
  [/Jordfelsbrytare|jordfelsautomat/i, 800, 200],
  [/Överspänningsskydd/i, 2500, 1000],
  [/Mätarskåp/i, 4000, 3000],
  [/Serviskabel/i, 300, 300],
  [/VP-rör/i, 6, 25],
  [/Installationskabel/i, 8, 15],
  [/Apparatdos/i, 15, 80],
  [/Vägguttag/i, 120, 250],
  [/Spisuttag/i, 600, 800],
  [/Strömbrytare/i, 150, 250],
  [/Takuttag/i, 600, 300],
  [/Utebelysning/i, 1200, 600],
  [/Utomhusuttag/i, 400, 500],
  [/Brandvarnare/i, 500, 400],
  [/Jordtag|potentialutjämning/i, 4000, 4000],
  // Ventilation och värme
  [/FTX-aggregat/i, 60000, 15000],
  [/aggregat|frånluftsfläkt/i, 25000, 8000],
  [/Spirokanal/i, 140, 160],
  [/Böjar och T-rör/i, 120, 60],
  [/Ljuddämpare/i, 1500, 500],
  [/Överluftsdon/i, 300, 200],
  [/luftsdon/i, 500, 400],
  [/Takhuv/i, 5000, 3000],
  [/Köksfläkt/i, 6000, 2500],
  [/Isolering av kanaler/i, 80, 80],
  [/Bergvärme/i, 130000, 70000],
  [/Frånluftsvärmepump|FVP/i, 90000, 25000],
  [/Luft\/vatten/i, 110000, 30000],
  [/Fjärrvärme/i, 60000, 20000],
  [/värmepump/i, 100000, 30000],
  [/Elpanna|elvärme|direktverkande/i, 30000, 10000],
  [/Elgolvvärme/i, 400, 200],
  [/Radiatorrör/i, 40, 100],
  [/Golvvärmerör/i, 12, 25],
  [/Spårskivor|värmefördelningsplåt/i, 250, 200],
  [/Golvvärmefördelare/i, 8000, 4000],
  [/Rumstermostat/i, 1500, 500],
  [/Element|radiator/i, 3500, 1500],
  // Fönster, dörrar och invändigt
  [/^Fönster/i, 7000, 1500],
  [/^Takfönster/i, 8000, 6000],
  [/^Spröjs/i, 900, 0],
  [/^Formfönster/i, 4000, 1000],
  [/Ytterdörr, pardörr/i, 45000, 6000],
  [/Innerdörr, pardörr/i, 8000, 3500],
  [/Ytterdörr/i, 25000, 4000],
  [/glasparti mot altan/i, 30000, 5000],
  [/Innerdörr/i, 4000, 2000],
  [/Skjutdörr inomhus/i, 6000, 3000],
  [/pocket/i, 9000, 4000],
  [/Garageport/i, 30000, 8000],
  [/Golv i torra rum/i, 450, 250],
  [/Klinker/i, 600, 900],
  [/Kakel/i, 500, 900],
  [/målning/i, 30, 120],
  [/^Kök/i, 120000, 30000],
  [/^Badrum/i, 25000, 8000],
  [/^WC/i, 10000, 4000],
  [/^Trappa/i, 40000, 15000],
  [/Garderober/i, 8000, 2000],
  // Projektering, avgifter och anslutningar (en post var)
  [/Bygglovsritningar/i, 40000, 0],
  [/Konstruktör/i, 50000, 0],
  [/Energiberäkning/i, 25000, 0],
  [/Bygglov, startbesked/i, 40000, 0],
  [/Kontrollansvarig/i, 35000, 0],
  [/vatten och avlopp/i, 200000, 0],
  [/Elanslutning/i, 25000, 0],
  [/Etablering/i, 40000, 30000],
  [/Markplanering/i, 30000, 60000],
];

/** Nyckel för en rad: del + namn med siffror utbytta, så att egna priser följer med när mängderna ändras */
export const priceKey = (l: Pick<ResultLine, 'section' | 'item'>) => `${l.section}|${l.item.replace(/\d+([,.]\d+)?/g, '#')}`;

/** Standardpris för en rad (0/0 om appen inte känner till materialet) */
export function defaultPrice(l: ResultLine): Price & { known: boolean } {
  // Rader som redan ingår i en annan rad kostar inget extra
  if (/Ingår i antalet ovan/i.test(l.note ?? '')) return { mat: 0, arb: 0, known: true };
  // Materialnamnet först (det är mest specifikt), sedan grupp + material
  for (const text of [l.item, `${l.group} ${l.item}`])
    for (const [re, mat, arb, unit] of RULES) if ((!unit || unit === l.unit) && re.test(text)) return { mat, arb, known: true };
  return { mat: 0, arb: 0, known: false };
}

/** Priset som gäller för raden: eget pris om det finns, annars standardpriset */
export function linePrice(house: House, l: ResultLine): Price & { own: boolean; known: boolean } {
  const d = defaultPrice(l);
  const o: PriceOverride | undefined = house.cost?.prices?.[priceKey(l)];
  return { mat: o?.mat ?? d.mat, arb: o?.arb ?? d.arb, own: o?.mat !== undefined || o?.arb !== undefined, known: d.known || !!o };
}

export const DEFAULT_MARGIN = 15;
export const costMargin = (h: House) => h.cost?.margin ?? DEFAULT_MARGIN;

export interface CostRow {
  line: ResultLine;
  price: Price & { own: boolean; known: boolean };
  mat: number;
  arb: number;
  sum: number;
}

export interface CostSummary {
  rows: CostRow[];
  bySection: { section: string; title: string; mat: number; arb: number; sum: number }[];
  mat: number;
  arb: number;
  total: number;
  margin: number;
  low: number;
  high: number;
  unknown: number;
  /** Egna rader (fasta belopp) och deras summa – ingår i total */
  extra: CostExtra[];
  own: number;
}

/** Kostnadskalkyl för alla rader */
export function costSummary(house: House, lines: ResultLine[]): CostSummary {
  const noLabor = !!house.cost?.noLabor;
  const rows = lines.map((line) => {
    const price = linePrice(house, line);
    const mat = line.qty * price.mat;
    const arb = noLabor ? 0 : line.qty * price.arb;
    return { line, price, mat, arb, sum: mat + arb };
  });
  const sec = new Map<string, { section: string; title: string; mat: number; arb: number; sum: number }>();
  for (const r of rows) {
    const s = sec.get(r.line.section) ?? { section: r.line.section, title: r.line.sectionTitle, mat: 0, arb: 0, sum: 0 };
    s.mat += r.mat;
    s.arb += r.arb;
    s.sum += r.sum;
    sec.set(r.line.section, s);
  }
  const mat = rows.reduce((s, r) => s + r.mat, 0);
  const arb = rows.reduce((s, r) => s + r.arb, 0);
  // Egna rader är fasta belopp (t.ex. tomt eller offert): de räknas in i totalen men inte i osäkerhetsmarginalen
  const extra = house.cost?.extra ?? [];
  const own = extra.reduce((s, x) => s + (x.amount || 0), 0);
  if (extra.length) sec.set('egna', { section: 'egna', title: 'Egna rader', mat: 0, arb: 0, sum: own });
  const total = mat + arb + own;
  const margin = costMargin(house);
  return {
    rows,
    bySection: [...sec.values()],
    mat,
    arb,
    total,
    margin,
    low: (total - own) * (1 - margin / 100) + own,
    high: (total - own) * (1 + margin / 100) + own,
    unknown: rows.filter((r) => !r.price.known).length,
    extra,
    own,
  };
}

/** Kronor med mellanslag som tusentalsavgränsare: 1 234 500 kr */
export const kr = (n: number) => `${Math.round(n).toLocaleString('sv-SE')} kr`;
/** Avrundat till närmaste 10 000 kr för totalsummor */
export const krRound = (n: number) => `${(Math.round(n / 10000) * 10000).toLocaleString('sv-SE')} kr`;
