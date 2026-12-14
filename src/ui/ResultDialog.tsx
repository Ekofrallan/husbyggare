// Fas 6 – Resultat: materiallista, kostnadskalkyl, byggordning och tidslinje, samlade varningar och
// checklista för bygglov, startbesked och kontrollplan – allt på ett ställe.
import { useEffect, useMemo, useState } from 'react';
import type { CostExtra } from '../model/types';
import { newId } from '../model/ops';
import { computeConstruction } from '../construction';
import { allWarnings, CHECK_PHASES, checklistFor } from '../result/checks';
import { downloadText, printHtml, resultCsv, resultHtml } from '../result/export';
import { livingArea, resultLines } from '../result/lines';
import { costSummary, defaultPrice, DEFAULT_MARGIN, kr, krRound, priceKey, type CostRow } from '../result/prices';
import { buildSchedule, fmtDate, OWN_FACTOR, weekDate } from '../result/schedule';
import type { House, PhaseOverride, PriceOverride } from '../model/types';
import { useStore } from '../store';
import { NumberField } from './fields';
import { BudgetTab } from './BudgetTab';
import { CompareTab } from './CompareTab';
import { budget } from '../result/budget';

type Tab = 'kostnad' | 'budget' | 'jamfor' | 'material' | 'tid' | 'varningar' | 'checklista';

const fmt = (n: number) => n.toLocaleString('sv-SE', { maximumFractionDigits: 1 });
const setCost = (fn: (c: NonNullable<House['cost']>) => NonNullable<House['cost']>) =>
  useStore.getState().applyHouse((h) => ({ ...h, cost: fn({ ...h.cost }) }));

/** En egen rad i kostnadskalkylen: namn och belopp som går att ändra, och en knapp för att ta bort den */
function ExtraRow({ x }: { x: CostExtra }) {
  const [name, setName] = useState(x.name);
  useEffect(() => setName(x.name), [x.name]);
  const update = (patch: Partial<CostExtra>) => setCost((c) => ({ ...c, extra: (c.extra ?? []).map((e) => (e.id === x.id ? { ...e, ...patch } : e)) }));
  return (
    <tr className="extra-row">
      <td colSpan={3}>
        <input
          className="extra-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => name.trim() !== x.name && update({ name: name.trim() || 'Egen rad' })}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
      </td>
      <td className="num">
        <PriceInput value={x.amount} def={x.amount} onCommit={(v) => update({ amount: v })} />
      </td>
      <td className="num">
        {kr(x.amount)}{' '}
        <button
          className="link"
          title="Ta bort raden"
          onClick={() => setCost((c) => ({ ...c, extra: (c.extra ?? []).filter((e) => e.id !== x.id) }))}
        >
          ✕
        </button>
      </td>
    </tr>
  );
}

/** Litet prisfält i tabellen: sparar när man lämnar fältet eller trycker Enter */
function PriceInput({ value, def, onCommit, disabled }: { value: number; def: number; onCommit: (v: number) => void; disabled?: boolean }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const v = parseFloat(text.replace(/\s/g, '').replace(',', '.'));
    if (Number.isFinite(v) && v >= 0 && v !== value) onCommit(v);
    else setText(String(value));
  };
  return (
    <input
      className={`price${value !== def ? ' own' : ''}`}
      value={text}
      disabled={disabled}
      inputMode="decimal"
      title={value !== def ? `Eget pris (standard ${fmt(def)} kr)` : 'Standardpris – klicka för att ändra'}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') {
          setText(String(value));
          (e.target as HTMLInputElement).blur();
        }
      }}
    />
  );
}

function savePrice(r: CostRow, field: keyof PriceOverride, v: number) {
  const key = priceKey(r.line);
  const d = defaultPrice(r.line);
  setCost((c) => {
    const prices = { ...c.prices };
    const o: PriceOverride = { ...prices[key], [field]: v };
    // Samma som standardpriset: inget eget pris behövs
    if (o.mat === d.mat) delete o.mat;
    if (o.arb === d.arb) delete o.arb;
    if (o.mat === undefined && o.arb === undefined) delete prices[key];
    else prices[key] = o;
    return { ...c, prices };
  });
}

export function ResultDialog({ onClose }: { onClose: () => void }) {
  const house = useStore((s) => s.house);
  const [tab, setTab] = useState<Tab>('kostnad');
  const layers = useMemo(() => computeConstruction(house), [house]);
  const lines = useMemo(() => resultLines(house, layers), [house, layers]);
  const cost = useMemo(() => costSummary(house, lines), [house, lines]);
  const schedule = useMemo(() => buildSchedule(house, layers, lines), [house, layers, lines]);
  const warnings = useMemo(() => allWarnings(house, layers), [house, layers]);
  const area = useMemo(() => livingArea(house), [house]);
  const bud = useMemo(() => budget({ house, cost, energy: layers.vent.energy, buildWeeks: schedule.buildWeeks, area }), [house, cost, layers, schedule, area]);
  const empty = !house.floors.some((f) => f.walls.length);
  const fileBase = house.name.replace(/[\\/:*?"<>|]/g, '') || 'hus';
  const warnCount = warnings.filter((w) => w.level === 'warn').length;
  const checks = checklistFor(house);
  const done = checks.filter((c) => house.checklist?.[c.id]).length;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const tabs: { id: Tab; label: string }[] = [
    { id: 'kostnad', label: 'Kostnad' },
    { id: 'budget', label: 'Budget och månadskostnad' },
    { id: 'jamfor', label: 'Jämför varianter' },
    { id: 'material', label: 'Materiallista' },
    { id: 'tid', label: 'Byggordning och tid' },
    { id: 'varningar', label: `Att kontrollera${warnCount ? ` (${warnCount})` : ''}` },
    { id: 'checklista', label: `Checklista (${done}/${checks.length})` },
  ];

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal result">
        <header>
          <h2>Resultat – {house.name}</h2>
          <div className="result-actions">
            <button disabled={empty} onClick={() => downloadText(resultCsv(house, cost), `${fileBase} – materiallista och kalkyl.csv`, 'text/csv;charset=utf-8')} title="Materiallista med priser – öppnas i Excel">
              Ladda ner Excel (CSV)
            </button>
            <button disabled={empty} onClick={() => printHtml(resultHtml(house, cost, schedule.phases, warnings, bud))} title="Skriv ut allt – eller välj Spara som PDF i utskriftsdialogen">
              Skriv ut / PDF
            </button>
            <button onClick={onClose}>Stäng</button>
          </div>
        </header>

        <div className="result-sum">
          <div>
            <small>Uppskattad kostnad</small>
            <b>{krRound(cost.total)}</b>
          </div>
          <div>
            <small>Troligt spann (± {cost.margin} %)</small>
            <b>
              {krRound(cost.low)} – {krRound(cost.high)}
            </b>
          </div>
          <div>
            <small>Per m² boyta ({fmt(area)} m²{cost.own ? ', utan egna rader' : ''})</small>
            <b>{area > 0 ? kr((cost.total - cost.own) / area) : '–'}</b>
          </div>
          <div>
            <small>Byggtid (efter startbesked)</small>
            <b>ca {fmt(schedule.buildWeeks)} veckor</b>
          </div>
        </div>

        <div className="seg result-tabs">
          {tabs.map((t) => (
            <button key={t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>
              {t.label}
            </button>
          ))}
        </div>

        <div className="result-body">
          {empty ? (
            <p className="note">Rita huset först – då räknas materiallista, kostnad och tidslinje fram här.</p>
          ) : tab === 'kostnad' ? (
            <CostTab cost={cost} house={house} />
          ) : tab === 'budget' ? (
            <BudgetTab b={bud} house={house} />
          ) : tab === 'jamfor' ? (
            <CompareTab house={house} />
          ) : tab === 'material' ? (
            <MaterialTab cost={cost} />
          ) : tab === 'tid' ? (
            <TimeTab phases={schedule.phases} total={schedule.totalWeeks} buildWeeks={schedule.buildWeeks} house={house} />
          ) : tab === 'varningar' ? (
            <div className="result-warnings">
              {warnings.length === 0 && <p className="note">Inga varningar – bra jobbat!</p>}
              {warnings.map((w, i) => (
                <p key={i} className={w.level === 'warn' ? 'warn' : 'tip'}>
                  <b>{w.source}:</b> {w.text}
                </p>
              ))}
            </div>
          ) : (
            <ChecklistTab house={house} />
          )}
        </div>
      </div>
    </div>
  );
}

function CostTab({ cost, house }: { cost: ReturnType<typeof costSummary>; house: House }) {
  const noLabor = !!house.cost?.noLabor;
  const own = Object.keys(house.cost?.prices ?? {}).length;
  const sections = new Map<string, CostRow[]>();
  for (const r of cost.rows) sections.set(r.line.section, [...(sections.get(r.line.section) ?? []), r]);
  return (
    <>
      <div className="result-options">
        <NumberField label="Osäkerhetsmarginal" value={cost.margin} unit="%" min={0} onCommit={(v) => setCost((c) => ({ ...c, margin: v === DEFAULT_MARGIN ? undefined : v }))} />
        <label className="check">
          <input type="checkbox" checked={noLabor} onChange={(e) => setCost((c) => ({ ...c, noLabor: e.target.checked || undefined }))} />
          Vi bygger själva – räkna bara material
        </label>
        {own > 0 && (
          <button onClick={() => confirm(`Ta bort era ${own} egna priser och gå tillbaka till standardpriserna?`) && setCost((c) => ({ ...c, prices: undefined }))}>
            Återställ priser ({own} egna)
          </button>
        )}
      </div>
      <p className="note">
        À-priserna är ungefärliga svenska priser 2026 inklusive moms – en uppskattning att utgå från, inte offerter. Klicka på ett
        pris för att ändra det; egna priser sparas i husfilen och visas i blått.
        {cost.unknown > 0 && ` ${cost.unknown} rader saknar pris (gulmarkerade) – fyll i dem själva.`}
      </p>
      <table className="qty result-table">
        <thead>
          <tr>
            <th>Material / arbete</th>
            <th className="num">Mängd</th>
            <th className="num">À-pris material</th>
            <th className="num">À-pris arbete</th>
            <th className="num">Summa</th>
          </tr>
        </thead>
        {[...sections.entries()].map(([id, rows]) => {
          const s = cost.bySection.find((x) => x.section === id)!;
          return (
            <tbody key={id}>
              <tr className="grp">
                <td colSpan={4}>{s.title}</td>
                <td className="num">{kr(s.sum)}</td>
              </tr>
              {rows.map((r, i) => (
                <tr key={i} className={r.price.known ? '' : 'unknown'}>
                  <td>
                    {r.line.item}
                    {r.line.note && <small>{r.line.note}</small>}
                  </td>
                  <td className="num">
                    {fmt(r.line.qty)} {r.line.unit}
                  </td>
                  <td className="num">
                    <PriceInput value={r.price.mat} def={defaultPrice(r.line).mat} onCommit={(v) => savePrice(r, 'mat', v)} />
                  </td>
                  <td className="num">
                    <PriceInput value={r.price.arb} def={defaultPrice(r.line).arb} disabled={noLabor} onCommit={(v) => savePrice(r, 'arb', v)} />
                  </td>
                  <td className="num">{kr(r.sum)}</td>
                </tr>
              ))}
            </tbody>
          );
        })}
        <tbody>
          <tr className="grp">
            <td colSpan={4}>Egna rader – t.ex. tomt, offerter eller annat som inte finns ovan</td>
            <td className="num">{kr(cost.own)}</td>
          </tr>
          {cost.extra.map((x) => (
            <ExtraRow key={x.id} x={x} />
          ))}
          <tr>
            <td colSpan={5}>
              <button
                className="add-extra"
                onClick={() => setCost((c) => ({ ...c, extra: [...(c.extra ?? []), { id: newId('k'), name: 'Egen rad', amount: 0 }] }))}
              >
                + Lägg till egen rad
              </button>
              <small> Ett fast belopp inkl. moms. Räknas in i totalen men inte i osäkerhetsmarginalen.</small>
            </td>
          </tr>
        </tbody>
        <tfoot>
          <tr className="tot">
            <td colSpan={2}>Totalt</td>
            <td className="num">{kr(cost.mat)}</td>
            <td className="num">{kr(cost.arb)}</td>
            <td className="num">{kr(cost.total)}</td>
          </tr>
        </tfoot>
      </table>
    </>
  );
}

function MaterialTab({ cost }: { cost: ReturnType<typeof costSummary> }) {
  const sections = new Map<string, Map<string, CostRow[]>>();
  for (const r of cost.rows) {
    const s = sections.get(r.line.sectionTitle) ?? new Map<string, CostRow[]>();
    s.set(r.line.group, [...(s.get(r.line.group) ?? []), r]);
    sections.set(r.line.sectionTitle, s);
  }
  return (
    <>
      <p className="note">Allt material för hela huset, räknat ur ritningen. Mängderna är uppskattningar – konstruktör och leverantörer tar fram de exakta.</p>
      <div className="result-material">
        {[...sections.entries()].map(([title, groups]) => (
          <section key={title}>
            <h3>{title}</h3>
            <table className="qty">
              <tbody>
                {[...groups.entries()].map(([g, rows]) => (
                  <MaterialGroup key={g} group={g} rows={rows} />
                ))}
              </tbody>
            </table>
          </section>
        ))}
      </div>
    </>
  );
}

function MaterialGroup({ group, rows }: { group: string; rows: CostRow[] }) {
  return (
    <>
      <tr className="grp">
        <td colSpan={2}>{group}</td>
      </tr>
      {rows.map((r, i) => (
        <tr key={i}>
          <td>
            {r.line.item}
            {r.line.note && <small>{r.line.note}</small>}
          </td>
          <td className="num">
            {fmt(r.line.qty)} {r.line.unit}
          </td>
        </tr>
      ))}
    </>
  );
}

const setSchedule = (fn: (s: NonNullable<House['schedule']>) => NonNullable<House['schedule']>) =>
  useStore.getState().applyHouse((h) => ({ ...h, schedule: fn({ ...h.schedule }) }));

/** Ändra en fas i tidslinjen (tomt = tillbaka till det uträknade) */
const setPhase = (id: string, patch: Partial<PhaseOverride>) =>
  setSchedule((s) => {
    const phases = { ...s.phases };
    const p = { ...phases[id], ...patch };
    (Object.keys(p) as (keyof PhaseOverride)[]).forEach((k) => (p[k] === undefined || p[k] === false || p[k] === 0) && k !== 'weeks' && delete p[k]);
    if (p.weeks === undefined) delete p.weeks;
    if (Object.keys(p).length) phases[id] = p;
    else delete phases[id];
    return { ...s, phases: Object.keys(phases).length ? phases : undefined };
  });

function TimeTab({ phases, total, buildWeeks, house }: { phases: ReturnType<typeof buildSchedule>['phases']; total: number; buildWeeks: number; house: House }) {
  const start = house.schedule?.start;
  const ticks: { w: number; label: string }[] = [];
  if (start) {
    // En markering per kvartal (eller per månad för korta projekt)
    const step = total > 70 ? 3 : 1;
    const d = new Date(start + 'T12:00:00');
    d.setDate(1);
    const end = weekDate(start, total);
    while (d <= end) {
      const w = (d.getTime() - new Date(start + 'T12:00:00').getTime()) / (7 * 864e5);
      if (w >= 0) ticks.push({ w, label: d.toLocaleDateString('sv-SE', { month: 'short', year: '2-digit' }) });
      d.setMonth(d.getMonth() + step);
    }
  } else for (let w = 0; w <= total; w += total > 60 ? 8 : 4) ticks.push({ w, label: `v ${w}` });
  const own = phases.filter((p) => p.own);
  const buildStart = phases.find((p) => !p.pre)?.start ?? 0;
  const changed = Object.keys(house.schedule?.phases ?? {}).length;
  return (
    <>
      <div className="result-options">
        <label className="field">
          <span>Projektet startar (projekteringen)</span>
          <input
            type="date"
            value={start ?? ''}
            onChange={(e) => setSchedule((s) => ({ ...s, start: e.target.value || undefined }))}
          />
        </label>
        {changed > 0 && (
          <button onClick={() => confirm(`Ta bort era ändringar i ${changed} faser och gå tillbaka till de uträknade tiderna?`) && setSchedule((s) => ({ ...s, phases: undefined }))}>
            Återställ faserna ({changed} ändrade)
          </button>
        )}
      </div>
      <p className="note">
        Ungefärlig ordning och tid för en byggfirma med 2–3 personer på plats: ca {fmt(buildWeeks)} veckor från startbesked till slutbesked
        ({fmt(total)} veckor med projektering och bygglov).
        {start && (
          <>
            {' '}
            Byggstart ca <b>{fmtDate(weekDate(start, buildStart))}</b>, inflyttning (slutbesked) ca <b>{fmtDate(weekDate(start, total))}</b>.
          </>
        )}{' '}
        Klicka på en fas för att ändra längden, lägga in väntetid före (semester, leveranstid) eller markera att ni gör den själva – egen
        insats räknas som {String(OWN_FACTOR).replace('.', ',')} gånger så lång tid (kvällar och helger). Leveranstider och väder kan förskjuta.
        {own.length > 0 && (
          <>
            {' '}
            <b>
              Egen insats: {own.length} faser, ca {fmt(own.reduce((s, p) => s + p.weeks, 0))} veckor.
            </b>
          </>
        )}
      </p>
      <div className="gantt">
        <div className="gantt-scale">
          {ticks.map((t) => (
            <span key={t.w} style={{ left: `${(t.w / total) * 100}%` }}>
              {t.label}
            </span>
          ))}
        </div>
        {phases.map((p) => (
          <details key={p.id} className="gantt-row">
            <summary>
              <span className="gantt-name">
                <b>
                  {p.name}
                  {p.own && <em className="own-tag"> egen insats</em>}
                </b>
                <small>
                  {p.delay > 0 && `+${fmt(p.delay)} v väntan · `}
                  {fmt(p.weeks)} v{p.custom || p.own ? '*' : ''}
                </small>
              </span>
              <span className="gantt-track">
                {p.delay > 0 && <i className="wait" style={{ left: `${((p.start - p.delay) / total) * 100}%`, width: `${(p.delay / total) * 100}%` }} />}
                <i className={p.pre ? 'pre' : p.own ? 'own' : ''} style={{ left: `${(p.start / total) * 100}%`, width: `${(p.weeks / total) * 100}%` }} />
              </span>
            </summary>
            {start && (
              <p className="note">
                {fmtDate(weekDate(start, p.start))} – {fmtDate(weekDate(start, p.start + p.weeks))}
              </p>
            )}
            <p className="note">{p.detail}</p>
            <div className="phase-edit">
              <NumberField label="Längd" value={p.weeks} unit="veckor" min={0.5} decimals={1} onCommit={(v) => setPhase(p.id, { weeks: v === p.auto && !p.own ? undefined : v })} />
              <NumberField label="Väntetid före" value={p.delay} unit="veckor" min={0} decimals={1} onCommit={(v) => setPhase(p.id, { delay: v })} />
              {!p.pre && (
                <label className="check">
                  <input type="checkbox" checked={p.own} onChange={(e) => setPhase(p.id, { own: e.target.checked, weeks: undefined })} />
                  Vi gör det själva (egen insats)
                </label>
              )}
              {(p.custom || p.delay > 0 || p.own) && (
                <button onClick={() => setPhase(p.id, { weeks: undefined, delay: undefined, own: undefined })}>Återställ ({fmt(p.auto)} v)</button>
              )}
            </div>
            {p.steps.map((s) => (
              <div key={s.layer}>
                <h4>{s.layer}</h4>
                <ol className="steps">
                  {s.items.map((x, i) => (
                    <li key={i}>{x}</li>
                  ))}
                </ol>
              </div>
            ))}
          </details>
        ))}
      </div>
    </>
  );
}

function ChecklistTab({ house }: { house: House }) {
  const items = checklistFor(house);
  const toggle = (id: string, on: boolean) =>
    useStore.getState().applyHouse((h) => {
      const checklist = { ...h.checklist };
      if (on) checklist[id] = true;
      else delete checklist[id];
      return { ...h, checklist };
    });
  return (
    <div className="checklist">
      <p className="note">
        Vägen från ritning till inflyttning för ett nytt småhus. Bocka av allt eftersom – det sparas i husfilen. Kraven kan skilja mellan
        kommuner; fråga byggnadsnämnden om något är oklart.
      </p>
      {CHECK_PHASES.map((ph) => (
        <section key={ph.id}>
          <h3>{ph.title}</h3>
          <p className="note">{ph.intro}</p>
          {items
            .filter((c) => c.phase === ph.id)
            .map((c) => (
              <label key={c.id} className="check check-item">
                <input type="checkbox" checked={!!house.checklist?.[c.id]} onChange={(e) => toggle(c.id, e.target.checked)} />
                <span>
                  {c.text}
                  {c.hint && <small>{c.hint}</small>}
                </span>
              </label>
            ))}
        </section>
      ))}
    </div>
  );
}
