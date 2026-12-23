// Samlade varningar från alla lager, och checklistan för bygglov, startbesked och kontrollplan.
import type { LayerId, LayerResult } from '../construction/types';
import { LAYER_ORDER } from '../construction';
import { sortedFloors } from '../model/levels';
import { crookedWalls } from '../model/ops';
import { roofModel } from '../model/roof';
import { detectRooms } from '../model/rooms';
import { plotWarnings } from '../model/plot';
import { planRuleWarnings } from '../model/detaljplan';
import { planCheck } from '../model/plancheck';
import type { House } from '../model/types';

export interface Warning {
  source: string;
  level: 'warn' | 'info';
  text: string;
}

/** Alla varningar och råd på ett ställe: först det som behöver kontrolleras, sedan tips */
export function allWarnings(house: House, layers: Record<LayerId, LayerResult>): Warning[] {
  const out: Warning[] = [];
  for (const f of sortedFloors(house)) {
    const rooms = detectRooms(f);
    const unnamed = rooms.filter((r) => !r.tag && r.type === 'ovrigt').length;
    if (unnamed) out.push({ source: `Ritningen – ${f.name}`, level: 'warn', text: `${unnamed} rum saknar namn och rumstyp. Rumstypen styr el, VA, ventilation och golv – markera rummet och välj typ.` });
    const crooked = crookedWalls(f).length;
    if (crooked) out.push({ source: `Ritningen – ${f.name}`, level: 'warn', text: `${crooked} väggar är nästan men inte helt raka. Det ger ett förenklat tak – använd "Räta upp väggarna" under Tak.` });
  }
  if (roofModel(house)?.skew) out.push({ source: 'Tak', level: 'info', text: 'Huset har sneda ytterväggar. Taket är avskuret längs dem, och takstolarna där måste specialtillverkas. Kontrollera taket med konstruktör.' });
  for (const t of plotWarnings(house)) out.push({ source: 'Tomten', level: 'warn', text: t });
  for (const t of planRuleWarnings(house)) out.push({ source: 'Detaljplanen', level: 'warn', text: t });
  for (const i of planCheck(house)) out.push({ source: 'Planlösningen', level: i.level, text: i.text });
  for (const id of LAYER_ORDER) for (const n of layers[id].notes) out.push({ source: layers[id].title, level: n.level, text: n.text });
  return out.sort((a, b) => (a.level === b.level ? 0 : a.level === 'warn' ? -1 : 1));
}

export type CheckPhase = 'bygglov' | 'startbesked' | 'kontrollplan' | 'slutbesked';

export const CHECK_PHASES: { id: CheckPhase; title: string; intro: string }[] = [
  { id: 'bygglov', title: 'Bygglov', intro: 'Ansökan till kommunens byggnadsnämnd. Börja med att kolla detaljplanen för tomten.' },
  { id: 'startbesked', title: 'Tekniskt samråd och startbesked', intro: 'Bygget får inte påbörjas förrän kommunen gett startbesked.' },
  { id: 'kontrollplan', title: 'Kontrollplan – det här ska kontrolleras under bygget', intro: 'Kontrollplanen tas fram med kontrollansvarig (KA) och fastställs i startbeskedet. Varje punkt signeras när den är gjord.' },
  { id: 'slutbesked', title: 'Slutsamråd och slutbesked', intro: 'Huset får inte flyttas in i förrän kommunen gett slutbesked.' },
];

export interface CheckItem {
  id: string;
  phase: CheckPhase;
  text: string;
  hint?: string;
  /** Visas bara om villkoret gäller för huset */
  when?: (h: House) => boolean;
}

const hasCellar = (h: House) => h.floors.some((f) => f.level < 0);
const hasStairs = (h: House) => h.floors.some((f) => (f.stairs ?? []).length > 0);
const hasRails = (h: House) => h.floors.some((f) => (f.balconies ?? []).length > 0) || h.floors.some((f) => f.walls.some((w) => w.kind === 'racke'));
const isFtx = (h: House) => (h.energy?.vent ?? 'ftx') === 'ftx';

export const CHECKLIST: CheckItem[] = [
  // Bygglov
  { id: 'bl-detaljplan', phase: 'bygglov', text: 'Kontrollera detaljplanen: byggrätt, högsta höjd, avstånd till tomtgräns och eventuell utformning', hint: 'Finns hos kommunen. Utanför detaljplan kan förhandsbesked behövas.' },
  { id: 'bl-karta', phase: 'bygglov', text: 'Beställ nybyggnadskarta från kommunen', hint: 'Grund för situationsplanen. Leveranstiden kan vara flera veckor.' },
  { id: 'bl-situationsplan', phase: 'bygglov', text: 'Situationsplan: huset utsatt på nybyggnadskartan med mått till tomtgräns, höjder och infart' },
  { id: 'bl-ritningar', phase: 'bygglov', text: 'Planritningar, fasadritningar och sektionsritning i skala', hint: 'Plan, fasader och två enkla sektioner (A–A och B–B genom husets mitt) kan tas ut under "Ritningar…". Arkitekt/ritare kompletterar med detaljer.' },
  { id: 'bl-ka', phase: 'bygglov', text: 'Anlita en certifierad kontrollansvarig (KA) och anmäl hen i ansökan' },
  { id: 'bl-ansokan', phase: 'bygglov', text: 'Skicka in bygglovsansökan (oftast via kommunens e-tjänst) och betala avgiften' },
  { id: 'bl-grannar', phase: 'bygglov', text: 'Grannar hörs om ni avviker från detaljplanen – prata gärna med dem i förväg' },
  { id: 'bl-beslut', phase: 'bygglov', text: 'Bygglovet beviljat och kungjort – vänta fyra veckor tills det vunnit laga kraft innan ni börjar bygga', hint: 'Ni får börja tidigare med startbesked, men då på egen risk om beslutet överklagas.' },
  // Startbesked
  { id: 'sb-samrad', phase: 'startbesked', text: 'Tekniskt samråd med kommunen, KA och byggherren (ni)' },
  { id: 'sb-kontrollplan', phase: 'startbesked', text: 'Förslag till kontrollplan (tas fram med KA)' },
  { id: 'sb-konstruktion', phase: 'startbesked', text: 'Konstruktionsritningar och beräkningar för grund, stomme, bjälklag och tak (konstruktör)' },
  { id: 'sb-energi', phase: 'startbesked', text: 'Energiberäkning som visar att BBR:s krav på primärenergital klaras', hint: 'Byggpanelen visar en första uppskattning under Ventilation och energi.' },
  { id: 'sb-fukt', phase: 'startbesked', text: 'Fuktsäkerhetsprojektering (t.ex. enligt ByggaF)' },
  { id: 'sb-brand', phase: 'startbesked', text: 'Brandskyddsbeskrivning (för småhus oftast enkel)' },
  { id: 'sb-va', phase: 'startbesked', text: 'VA-ritning, anmälan om anslutning till kommunalt VA (förbindelsepunkt)' },
  { id: 'sb-vent', phase: 'startbesked', text: 'Ventilationsritning med flöden' },
  { id: 'sb-el', phase: 'startbesked', text: 'Ansök om elanslutning hos nätägaren (lång leveranstid – gör det tidigt)' },
  { id: 'sb-besked', phase: 'startbesked', text: 'Startbesked mottaget – nu får bygget påbörjas' },
  // Kontrollplan
  { id: 'kp-utsattning', phase: 'kontrollplan', text: 'Utstakning och lägeskontroll av huset', hint: 'Görs av kommunen eller behörig mätfirma.' },
  { id: 'kp-mark', phase: 'kontrollplan', text: 'Markarbeten: schakt, packning, dränering och radonskydd' },
  { id: 'kp-kallare', phase: 'kontrollplan', text: 'Källare: fuktskydd och dränering på utsidan av källarväggarna innan återfyllning', when: hasCellar },
  { id: 'kp-grund', phase: 'kontrollplan', text: 'Grund: isolering, armering och kantbalk innan gjutning (egenkontroll med foton)' },
  { id: 'kp-betongfukt', phase: 'kontrollplan', text: 'Fuktmätning i betongplattan innan golv läggs' },
  { id: 'kp-stomme', phase: 'kontrollplan', text: 'Stomme: bärande väggar, avväxlingar, förankring och stagning enligt konstruktionsritningar' },
  { id: 'kp-tak', phase: 'kontrollplan', text: 'Tak: takstolar/balkar, infästningar och stagning; underlagstak och genomföringar' },
  { id: 'kp-fukt', phase: 'kontrollplan', text: 'Fuktskydd under bygget: väderskydd, virke torrt innan det byggs in (fuktkvot under 16–18 %)' },
  { id: 'kp-tathet', phase: 'kontrollplan', text: 'Ångspärr hel och tät, lufttäthetsprovning', hint: 'Gärna provning innan gipsen sätts upp, så att läckor kan åtgärdas.' },
  { id: 'kp-vatrum', phase: 'kontrollplan', text: 'Tätskikt i våtrum utfört av behörigt företag (branschregler, t.ex. GVK eller BKR) – intyg' },
  { id: 'kp-va', phase: 'kontrollplan', text: 'VA: täthetsprovning av tappvatten och avlopp, fall på avloppsledningar – intyg (gärna Säker Vatten)' },
  { id: 'kp-el', phase: 'kontrollplan', text: 'El: installation av auktoriserat elföretag – egenkontroll och installationsintyg' },
  { id: 'kp-vent', phase: 'kontrollplan', text: 'Ventilation: injustering av flöden och protokoll', when: (h) => !isFtx(h) },
  { id: 'kp-ftx', phase: 'kontrollplan', text: 'Ventilation: injustering av FTX-aggregat och flöden, OVK (obligatorisk ventilationskontroll) före inflyttning', when: isFtx },
  { id: 'kp-brand', phase: 'kontrollplan', text: 'Brandskydd: brandvarnare på varje våning, utrymningsvägar (fönster som går att öppna i sovrum)' },
  { id: 'kp-trappa', phase: 'kontrollplan', text: 'Trappa: steghöjd, stegdjup, ledstång och räcke enligt BBR', when: hasStairs },
  { id: 'kp-racke', phase: 'kontrollplan', text: 'Räcken minst 1,1 m där fallhöjden är över 2 m, utan klättervänliga spjälor', when: hasRails },
  { id: 'kp-tillganglighet', phase: 'kontrollplan', text: 'Tillgänglighet: entréplanets hygienrum, dörrbredder och trösklar enligt BBR' },
  { id: 'kp-energi', phase: 'kontrollplan', text: 'Energi: kontroll att isoleringstjocklekar, fönster och värmesystem stämmer med energiberäkningen' },
  // Slutbesked
  { id: 'ss-intyg', phase: 'slutbesked', text: 'Samla intyg: el, VA, våtrum, ventilation, lufttäthet och KA:s utlåtande' },
  { id: 'ss-relation', phase: 'slutbesked', text: 'Relationsritningar om huset avviker från bygglovsritningarna' },
  { id: 'ss-energi', phase: 'slutbesked', text: 'Verifiering av energiprestanda (mätning eller beräkning) – energideklaration inom två år' },
  { id: 'ss-samrad', phase: 'slutbesked', text: 'Slutsamråd med kommunen och KA' },
  { id: 'ss-besked', phase: 'slutbesked', text: 'Slutbesked mottaget – nu får huset tas i bruk' },
];

export const checklistFor = (h: House) => CHECKLIST.filter((c) => !c.when || c.when(h));
