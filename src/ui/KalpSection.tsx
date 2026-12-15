// Bankens kalkyl "kvar att leva på" längst ner i budgetfliken: hushållet, lönerna och andra lån, och
// om pengarna räcker om räntan blir högre. Valen sparas i house.budget.kalp.
import { useEffect, useState } from 'react';
import { kalp, KALP_DEFAULTS } from '../result/kalp';
import type { Budget } from '../result/budget';
import { kr, krRound } from '../result/prices';
import type { House, KalpSettings } from '../model/types';
import { useStore } from '../store';
import { NumberField } from './fields';

const sv = (n: number) => Math.round(n).toLocaleString('sv-SE');

function setKalp(fn: (k: KalpSettings) => KalpSettings) {
  useStore.getState().applyHouse((h) => {
    const k = fn({ ...h.budget?.kalp });
    for (const key of Object.keys(k) as (keyof KalpSettings)[]) if (k[key] == null) delete k[key];
    const budget = { ...h.budget, kalp: Object.keys(k).length ? k : undefined };
    if (!budget.kalp) delete budget.kalp;
    return { ...h, budget: Object.keys(budget).length ? budget : undefined };
  });
}

/** Kronor per månad: tomt fält = förslaget (eller 0) */
function Kr({ value, own, onCommit, placeholder }: { value: number; own: boolean; onCommit: (v: number | undefined) => void; placeholder?: string }) {
  const [text, setText] = useState(own || value ? sv(value) : '');
  useEffect(() => setText(own || value ? sv(value) : ''), [value, own]);
  return (
    <input
      className={`price${own ? ' own' : ''}`}
      style={{ width: 110 }}
      value={text}
      placeholder={placeholder}
      inputMode="numeric"
      onChange={(e) => setText(e.target.value)}
      onFocus={(e) => e.target.select()}
      onBlur={() => {
        const t = text.replace(/[\s kr]/g, '');
        if (t === '') return onCommit(undefined);
        const v = parseFloat(t.replace(',', '.'));
        if (Number.isFinite(v) && v >= 0) onCommit(Math.round(v));
        else setText(own || value ? sv(value) : '');
      }}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}

export function KalpSection({ b, house }: { b: Budget; house: House }) {
  const s = house.budget?.kalp ?? {};
  const k = kalp(b, s);
  const hasIncome = k.gross.some((g) => g > 0) || k.netOwn.some(Boolean);
  const setArr = (key: 'gross' | 'net', i: number, v: number | undefined) =>
    setKalp((x) => {
      const arr: (number | null)[] = [...(x[key] ?? [])];
      while (arr.length < 2) arr.push(null);
      arr[i] = v ?? null;
      const any = arr.some((n) => n != null);
      return { ...x, [key]: any ? (key === 'gross' ? arr.map((n) => n ?? 0) : arr) : undefined };
    });
  const max = Math.min(k.maxKalp, k.maxDti);
  const ok = k.left >= 0;
  const D = KALP_DEFAULTS;

  return (
    <div className="kalp">
      <h3>Räcker pengarna? Bankens kalkyl</h3>
      <p className="note">
        Banken räknar på vad hushållet har kvar att leva på varje månad om räntan skulle stiga till ca {D.stress} %. Fyll i hushållet och
        lönerna. Skatten uppskattas med 2026 års regler, men du kan skriva in lönen efter skatt från lönebeskedet i stället.
      </p>
      <div className="result-options">
        <label className="field">
          <span>Vuxna</span>
          <select value={k.adults} onChange={(e) => setKalp((x) => ({ ...x, adults: Number(e.target.value) === D.adults ? undefined : Number(e.target.value) }))}>
            <option value={1}>1</option>
            <option value={2}>2</option>
          </select>
        </label>
        <label className="field">
          <span>Barn</span>
          <select value={k.children} onChange={(e) => setKalp((x) => ({ ...x, children: Number(e.target.value) || undefined }))}>
            {[0, 1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Bilar</span>
          <select value={k.cars} onChange={(e) => setKalp((x) => ({ ...x, cars: Number(e.target.value) === D.cars ? undefined : Number(e.target.value) }))}>
            {[0, 1, 2, 3].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
      </div>
      <table className="qty result-table budget-table kalp-income">
        <thead>
          <tr>
            <th></th>
            <th className="num">Lön före skatt</th>
            <th className="num">Efter skatt</th>
          </tr>
        </thead>
        <tbody>
          {k.gross.map((g, i) => (
            <tr key={i}>
              <td>Vuxen {i + 1}</td>
              <td className="num">
                <Kr value={g} own={g > 0} placeholder="kr/mån" onCommit={(v) => setArr('gross', i, v)} />
              </td>
              <td className="num">
                <Kr value={k.net[i]} own={k.netOwn[i]} placeholder="uppskattas" onCommit={(v) => setArr('net', i, v)} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="result-options">
        <NumberField label="Kommunalskatt" value={k.tax} unit="%" decimals={2} onCommit={(v) => setKalp((x) => ({ ...x, tax: v === D.tax ? undefined : v }))} />
        <NumberField label="Kalkylränta" value={k.stress} unit="%" decimals={1} onCommit={(v) => setKalp((x) => ({ ...x, stress: v === D.stress ? undefined : v }))} />
        <label className="field">
          <span>Andra lån, skuld</span>
          <span className="input-unit">
            <Kr value={s.otherDebt ?? 0} own={!!s.otherDebt} placeholder="0" onCommit={(v) => setKalp((x) => ({ ...x, otherDebt: v || undefined }))} />
            <span>kr</span>
          </span>
        </label>
        <label className="field">
          <span>Andra lån per månad</span>
          <span className="input-unit">
            <Kr value={s.otherMonth ?? 0} own={!!s.otherMonth} placeholder="0" onCommit={(v) => setKalp((x) => ({ ...x, otherMonth: v || undefined }))} />
            <span>kr</span>
          </span>
        </label>
      </div>

      {!hasIncome ? (
        <p className="note">Fyll i lönerna, så räknar appen ut vad som blir kvar.</p>
      ) : (
        <>
          <table className="qty result-table budget-table">
            <tbody>
              <tr>
                <td colSpan={2}>Inkomster efter skatt</td>
                <td className="num">{kr(k.income - k.benefit)}</td>
              </tr>
              {k.benefit > 0 && (
                <tr>
                  <td colSpan={2}>
                    Barnbidrag
                    <small>1 250 kr per barn och flerbarnstillägg.</small>
                  </td>
                  <td className="num">{kr(k.benefit)}</td>
                </tr>
              )}
              <tr>
                <td colSpan={2}>
                  Levnadskostnader
                  <small>
                    Mat, kläder, hushållsel, vatten, hemförsäkring, telefon, fritid och bil. Förslaget: {sv(D.adult1)} kr för en vuxen
                    {k.adults > 1 ? `, ${sv(D.adult2)} kr för den andra` : ''}
                    {k.children ? `, ${sv(D.child)} kr per barn` : ''}
                    {k.cars ? `, ${sv(D.car)} kr per bil` : ''}.
                  </small>
                </td>
                <td className="num">
                  −<Kr value={k.living} own={k.livingOwn} onCommit={(v) => setKalp((x) => ({ ...x, living: v }))} />
                </td>
              </tr>
              <tr>
                <td colSpan={2}>
                  Ränta med kalkylräntan {String(k.stress).replace('.', ',')} %, efter ränteavdrag
                  <small>På bolånet {kr(k.loan)}. Med din ränta blir det {kr(b.interest - b.deduction)}.</small>
                </td>
                <td className="num">−{kr(k.interest - k.deduction)}</td>
              </tr>
              <tr>
                <td colSpan={2}>Amortering ({b.amortPct} % per år)</td>
                <td className="num">−{kr(k.amort)}</td>
              </tr>
              <tr>
                <td colSpan={2}>
                  Drift av huset
                  <small>Uppvärmning, elnät, sopor, försäkring och underhåll. Hushållsel och vatten finns i levnadskostnaderna.</small>
                </td>
                <td className="num">−{kr(k.drift)}</td>
              </tr>
              {k.other > 0 && (
                <tr>
                  <td colSpan={2}>Andra lån</td>
                  <td className="num">−{kr(k.other)}</td>
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr className="tot">
                <td colSpan={2}>Kvar att leva på per månad</td>
                <td className={`num ${ok ? 'cmp-good' : 'cmp-bad'}`}>{kr(k.left)}</td>
              </tr>
            </tfoot>
          </table>
          {ok ? (
            <p className="tip">
              Kalkylen går ihop med {kr(k.left)} över varje månad, även med {String(k.stress).replace('.', ',')} % ränta. Bankerna vill att det
              blir något över, och marginalen gör att oväntade utgifter går att klara.
            </p>
          ) : (
            <p className="warn">
              Kalkylen går inte ihop: det fattas {kr(-k.left)} i månaden med {String(k.stress).replace('.', ',')} % ränta. Banken lånar troligen
              inte ut hela beloppet. Mer kontantinsats, ett billigare hus eller högre inkomster gör skillnad.
            </p>
          )}
          <dl className="facts budget-facts">
            <dt>Skuldkvot (alla lån delat med årsinkomsten före skatt)</dt>
            <dd className={k.dti > D.maxDti ? 'cmp-bad' : undefined}>
              {k.dti ? `${k.dti.toFixed(1).replace('.', ',')} gånger` : '–'}
            </dd>
            <dt>Största lån som kalkylen klarar</dt>
            <dd>{krRound(k.maxKalp)}</dd>
            {k.gross.some((g) => g > 0) && (
              <>
                <dt>Största lån med skuldkvot {String(D.maxDti).replace('.', ',')}</dt>
                <dd>{krRound(k.maxDti)}</dd>
              </>
            )}
            <dt>Bolånet du behöver</dt>
            <dd className={k.loan > max ? 'cmp-bad' : 'cmp-good'}>{krRound(k.loan)}</dd>
          </dl>
          {k.dti > D.maxDti && (
            <p className="warn">
              Lånen är mer än {String(D.maxDti).replace('.', ',')} gånger hushållets årsinkomst. Många banker lånar inte ut mer än så, även om
              kalkylen går ihop.
            </p>
          )}
        </>
      )}
      <p className="note">
        Det här är en uppskattning. Varje bank har egna schabloner och egen kalkylränta (ofta 6–8 %), och räknar också med t.ex. CSN och
        underhållsbidrag. Ta med siffrorna till banken när ni ansöker om lånelöfte.
      </p>
    </div>
  );
}
