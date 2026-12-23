// Fliken Budget och månadskostnad i Resultat: alla engångskostnader utöver bygget, lånet och vad det
// kostar att bo i huset per månad. Allt går att ändra; egna belopp sparas i house.budget.
import { useEffect, useState } from 'react';
import { BUDGET_DEFAULTS, RULES, type Budget } from '../result/budget';
import { kr, krRound } from '../result/prices';
import type { BudgetSettings, House } from '../model/types';
import { useStore } from '../store';
import { NumberField } from './fields';
import { KalpSection } from './KalpSection';

const setBudget = (fn: (b: BudgetSettings) => BudgetSettings) =>
  useStore.getState().applyHouse((h) => ({ ...h, budget: clean(fn({ ...h.budget })) }));

/** Ta bort tomma fält så att husfilen inte fylls med skräp */
function clean(b: BudgetSettings): BudgetSettings | undefined {
  const out: BudgetSettings = {};
  for (const [k, v] of Object.entries(b)) {
    if (v == null) continue;
    if (typeof v === 'object' && !Object.keys(v).length) continue;
    (out as Record<string, unknown>)[k] = v;
  }
  return Object.keys(out).length ? out : undefined;
}

const sv = (n: number) => Math.round(n).toLocaleString('sv-SE');
const pct = (n: number, d = 0) => `${n.toFixed(d).replace('.', ',')} %`;

/** Fält för kronor: visar tusentalsmellanrum och sparar när man lämnar fältet */
function KrInput({ value, own, onCommit, onReset, width = 104 }: { value: number; own: boolean; onCommit: (v: number) => void; onReset?: () => void; width?: number }) {
  const [text, setText] = useState(sv(value));
  useEffect(() => setText(sv(value)), [value]);
  const commit = () => {
    const t = text.replace(/[\s kr]/g, '').replace(',', '.');
    if (t === '' && onReset) return onReset();
    const v = parseFloat(t);
    if (Number.isFinite(v) && v >= 0 && Math.round(v) !== Math.round(value)) onCommit(Math.round(v));
    else setText(sv(value));
  };
  return (
    <input
      className={`price${own ? ' own' : ''}`}
      style={{ width }}
      value={text}
      inputMode="numeric"
      title={own ? 'Eget belopp – töm fältet för att gå tillbaka till förslaget' : 'Förslag – klicka för att skriva ett eget belopp'}
      onChange={(e) => setText(e.target.value)}
      onFocus={(e) => e.target.select()}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') {
          setText(sv(value));
          (e.target as HTMLInputElement).blur();
        }
      }}
    />
  );
}

export function BudgetTab({ b, house }: { b: Budget; house: House }) {
  const s = house.budget ?? {};
  const setItem = (id: string, v: number | undefined) =>
    setBudget((x) => {
      const items = { ...x.items };
      if (v == null) delete items[id];
      else items[id] = v;
      return { ...x, items };
    });
  const setRun = (id: string, v: number | undefined) =>
    setBudget((x) => {
      const run = { ...x.run };
      if (v == null) delete run[id];
      else run[id] = v;
      return { ...x, run };
    });
  const toggle = (id: string, on: boolean) =>
    setBudget((x) => {
      const off = { ...x.off };
      if (on) delete off[id];
      else off[id] = true;
      return { ...x, off };
    });
  const lowCash = b.cash < b.minCash;
  const yearRun = b.run.reduce((a, r) => a + r.year, 0);

  return (
    <div className="budget">
      <div className="result-sum budget-sum">
        <div>
          <small>Hela budgeten</small>
          <b>{krRound(b.total)}</b>
        </div>
        <div>
          <small>Lån ({pct(b.ltv * 100)} av värdet)</small>
          <b>{krRound(b.loan)}</b>
        </div>
        <div>
          <small>Per månad, allt inräknat</small>
          <b>{kr(Math.round(b.month / 100) * 100)}</b>
        </div>
        <div>
          <small>Per månad utan amortering</small>
          <b>{kr(Math.round(b.monthNoAmort / 100) * 100)}</b>
        </div>
      </div>

      <h3>Engångskostnader</h3>
      <p className="note">
        Förslagen är ungefärliga belopp för 2026 – avgifterna skiljer sig mycket mellan kommuner. Klicka på ett belopp för att skriva in
        ert eget (visas i blått), och töm fältet för att gå tillbaka till förslaget.
      </p>
      <table className="qty result-table budget-table">
        <tbody>
          {b.items.map((i) => (
            <tr key={i.id} className={i.off ? 'off' : ''}>
              <td className="budget-check">
                {i.optional && <input type="checkbox" checked={!i.off} onChange={(e) => toggle(i.id, e.target.checked)} title="Ta med i budgeten" />}
              </td>
              <td>
                {i.label}
                <small>{i.hint}</small>
              </td>
              <td className="num">
                {i.id === 'tomt' ? (
                  <KrInput value={s.plotPrice ?? 0} own={!!s.plotPrice} onCommit={(v) => setBudget((x) => ({ ...x, plotPrice: v || undefined }))} onReset={() => setBudget((x) => ({ ...x, plotPrice: undefined }))} />
                ) : i.computed ? (
                  <span className="budget-calc">{kr(i.amount)}</span>
                ) : i.off ? (
                  <span className="budget-calc">–</span>
                ) : (
                  <KrInput value={i.amount} own={i.own} onCommit={(v) => setItem(i.id, v === i.suggested ? undefined : v)} onReset={() => setItem(i.id, undefined)} />
                )}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="tot">
            <td />
            <td>Totalt</td>
            <td className="num">{kr(b.total)}</td>
          </tr>
        </tfoot>
      </table>
      {!s.plotPrice && <p className="tip">Skriv in vad tomten kostar – då räknas lagfarten också.</p>}
      <div className="result-options">
        <NumberField label="Reserv" value={s.reserve ?? BUDGET_DEFAULTS.reserve} unit="%" onCommit={(v) => setBudget((x) => ({ ...x, reserve: v === BUDGET_DEFAULTS.reserve ? undefined : v }))} />
        <label className="field">
          <span>Pantbrev som redan finns</span>
          <span className="input-unit">
            <KrInput value={s.oldDeeds ?? 0} own={!!s.oldDeeds} width={120} onCommit={(v) => setBudget((x) => ({ ...x, oldDeeds: v || undefined }))} />
            <em>kr</em>
          </span>
        </label>
      </div>

      <h3>Lånet</h3>
      <div className="result-options">
        <label className="field">
          <span>Kontantinsats</span>
          <span className="input-unit">
            <KrInput value={b.cash} own={s.cash != null} width={120} onCommit={(v) => setBudget((x) => ({ ...x, cash: v }))} onReset={() => setBudget((x) => ({ ...x, cash: undefined }))} />
            <em>kr</em>
          </span>
        </label>
        <NumberField label="Bolåneränta" value={b.rate} unit="%" decimals={2} onCommit={(v) => setBudget((x) => ({ ...x, rate: v === BUDGET_DEFAULTS.rate ? undefined : v }))} />
        <label className="field">
          <span>Husets värde när det är klart</span>
          <span className="input-unit">
            <KrInput value={b.value} own={s.value != null} width={120} onCommit={(v) => setBudget((x) => ({ ...x, value: v || undefined }))} onReset={() => setBudget((x) => ({ ...x, value: undefined }))} />
            <em>kr</em>
          </span>
        </label>
      </div>
      {lowCash && (
        <p className="warn">
          Kontantinsatsen är för liten. Bolånet får vara högst {pct(RULES.maxLtv * 100)} av värdet, så ni behöver minst {kr(b.minCash)} själva
          (eller ett annat lån till resten, ofta dyrare).
        </p>
      )}
      <dl className="facts budget-facts">
        <dt>Bolån</dt>
        <dd>{kr(b.loan)}</dd>
        <dt>Belåningsgrad</dt>
        <dd>{pct(b.ltv * 100, 1)}</dd>
        <dt>Amorteringskrav</dt>
        <dd>{b.amortPct ? `${b.amortPct} % per år` : 'inget'}</dd>
        {b.amortPct > 0 && (
          <>
            <dt>{b.amortPct === 2 ? 'Amorteringen blir 1 % när lånet är under' : 'Amorteringen slutar när lånet är under'}</dt>
            <dd>{krRound(b.value * (b.amortPct === 2 ? 0.7 : 0.5))}</dd>
          </>
        )}
      </dl>

      <h3>Per månad</h3>
      <table className="qty result-table budget-table">
        <tbody>
          <tr className="grp">
            <td colSpan={2}>Lånet</td>
            <td className="num">{kr(b.interest - b.deduction + b.amort)}</td>
          </tr>
          <tr>
            <td colSpan={2}>
              Ränta
              <small>{pct(b.rate, 2)} på {kr(b.loan)}</small>
            </td>
            <td className="num">{kr(b.interest)}</td>
          </tr>
          <tr>
            <td colSpan={2}>
              Ränteavdrag
              <small>Skatten minskar med 30 % av räntan (21 % på ränta över 100 000 kr per år).</small>
            </td>
            <td className="num">−{kr(b.deduction)}</td>
          </tr>
          <tr>
            <td colSpan={2}>
              Amortering
              <small>{b.amortPct ? `${b.amortPct} % av lånet per år. Det är ett sparande – pengarna blir kvar i huset.` : 'Inget krav när lånet är högst 50 % av värdet.'}</small>
            </td>
            <td className="num">{kr(b.amort)}</td>
          </tr>
          <tr className="grp">
            <td colSpan={2}>Drift</td>
            <td className="num">{kr(b.runMonth)}</td>
          </tr>
          {b.run.map((r) => (
            <tr key={r.id}>
              <td colSpan={2}>
                {r.label}
                <small>{r.hint}</small>
              </td>
              <td className="num">
                {r.id === 'solel' ? <span className="budget-calc">{kr(r.year)}</span> : <KrInput value={r.year} own={r.own} onCommit={(v) => setRun(r.id, v)} onReset={() => setRun(r.id, undefined)} />}
                <small>{r.id === 'solel' ? 'per år' : 'kr/år'} · {kr(r.year / 12)}/mån</small>
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="tot">
            <td colSpan={2}>Totalt per månad</td>
            <td className="num">{kr(b.month)}</td>
          </tr>
        </tfoot>
      </table>
      <div className="result-options">
        <NumberField label="Elpris allt inräknat" value={s.elPrice ?? BUDGET_DEFAULTS.elPrice} unit="kr/kWh" decimals={2} onCommit={(v) => setBudget((x) => ({ ...x, elPrice: v === BUDGET_DEFAULTS.elPrice ? undefined : v }))} />
        <NumberField label="Hushållsel per år" value={s.householdKwh ?? BUDGET_DEFAULTS.householdKwh} unit="kWh" onCommit={(v) => setBudget((x) => ({ ...x, householdKwh: v === BUDGET_DEFAULTS.householdKwh ? undefined : v }))} />
      </div>
      {b.solar && (
        <>
          <div className="result-options">
            <NumberField label="Solel ni använder själva" value={Math.round(b.solar.share * 100)} unit="%" onCommit={(v) => setBudget((x) => ({ ...x, solarOwn: v === Math.round(b.solar!.suggested * 100) ? undefined : Math.min(100, v) }))} />
            <NumberField label="Betalt för såld el" value={s.solarSell ?? BUDGET_DEFAULTS.solarSell} unit="kr/kWh" decimals={2} onCommit={(v) => setBudget((x) => ({ ...x, solarSell: v === BUDGET_DEFAULTS.solarSell ? undefined : v }))} />
          </div>
          <p className="note">
            Andelen ni använder själva är en tumregel för ett hus utan batteri. Den blir högre om ni laddar bilen eller kör tvätt och varmvatten mitt på dagen. Skattereduktionen på 60 öre för såld el togs bort 1 januari
            2026, så den räknas inte med. Priset för solcellerna i kalkylen är före avdraget för grön teknik (ca 15 %). Fråga Skatteverket om det gäller ert bygge.
          </p>
        </>
      )}
      <p className="note">
        Driften blir ca {kr(yearRun)} per år. Elpriset ska vara med nätavgift, energiskatt och moms. Energin kommer från husets
        energiberäkning (ventilation, uppvärmning och klimatort under fliken Bygg). Regler för bolån och skatter gäller från 1 april 2026:
        högst 90 % lån, amortering 2 % över 70 % belåning och 1 % över 50 %. Lagfart 1,5 % och pantbrev 2 %. Banken gör sin egen
        kalkyl med högre ränta, se nedan.
      </p>
      <KalpSection b={b} house={house} />
    </div>
  );
}
