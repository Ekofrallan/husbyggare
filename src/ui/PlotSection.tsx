// Tomten i panelen under Hus: rita eller skapa tomtgränsen, fastighetsbeteckning, detaljplanens
// krav (minsta avstånd och byggrätt) och hur huset står i förhållande till dem.
import { useState } from 'react';
import { formatArea, formatM } from '../editor/format';
import { compassName, planBearing } from '../model/north';
import { DEFAULT_MIN_DIST, houseFootprint, plotCheck, plotWarnings, rectPlot, rotatePlot } from '../model/plot';
import type { House, Plot } from '../model/types';
import { heights, planRuleWarnings } from '../model/detaljplan';
import { useStore } from '../store';
import { NumberField, TextField } from './fields';

/** Väderstreck för en tomtsida: åt vilket håll sidan ligger sett från huset */
function sideName(house: House, from: { x: number; y: number }, to: { x: number; y: number }) {
  const v = { x: to.x - from.x, y: to.y - from.y };
  if (Math.hypot(v.x, v.y) < 1) return '';
  return compassName(planBearing(house, v));
}

export function PlotSection() {
  const house = useStore((s) => s.house);
  const tool = useStore((s) => s.tool);
  const { applyHouse, setTool } = useStore.getState();
  // Förslag: 5 m runt huset åt sidorna och 10 m framför och bakom, i hela meter
  const size = () => {
    const hp = houseFootprint(house).outer.flat();
    if (!hp.length) return { w: 25000, d: 35000 };
    const bw = Math.max(...hp.map((p) => p.x)) - Math.min(...hp.map((p) => p.x));
    const bd = Math.max(...hp.map((p) => p.y)) - Math.min(...hp.map((p) => p.y));
    return { w: Math.ceil((bw + 10000) / 1000) * 1000, d: Math.ceil((bd + 20000) / 1000) * 1000 };
  };
  const [w, setW] = useState(() => size().w);
  const [d, setD] = useState(() => size().d);
  const plot = house.plot;
  const info = plotCheck(house);
  const set = (p: Partial<Plot>) => applyHouse((h) => (h.plot ? { ...h, plot: { ...h.plot, ...p } } : h));
  const rule = plot?.maxBya != null ? 'm2' : plot?.maxPct != null ? 'pct' : 'none';

  if (!plot || !info)
    return (
      <>
        <h3>Tomten</h3>
        <p className="note">
          Rita tomtgränsen för att se husets avstånd till gränserna och hur mycket av tomten huset tar. Måtten finns på kommunens
          karta eller i lantmäteriets fastighetskarta.
        </p>
        <div className="row wrap">
          <button className={tool === 'tomt' ? 'active' : ''} onClick={() => setTool('tomt')}>
            Rita tomtgränsen
          </button>
        </div>
        <div className="plot-rect">
          <span className="muted">eller en rektangulär tomt runt huset:</span>
          <NumberField label="Bredd (vänster–höger)" value={w / 1000} unit="m" decimals={1} onCommit={(v) => setW(v * 1000)} />
          <NumberField label="Djup (uppåt–nedåt)" value={d / 1000} unit="m" decimals={1} onCommit={(v) => setD(v * 1000)} />
          <button onClick={() => w >= 3000 && d >= 3000 && applyHouse((h) => ({ ...h, plot: { pts: rectPlot(h, w, d) } }))}>Skapa tomten</button>
        </div>
      </>
    );

  const warns = [...plotWarnings(house), ...planRuleWarnings(house)];
  const h = heights(house);
  const mOpt = (v: number | undefined) => (v == null ? '' : String(v / 1000));
  return (
    <>
      <h3>Tomten</h3>
      <TextField label="Fastighetsbeteckning" value={plot.name ?? ''} onCommit={(name) => set({ name: name || undefined })} />
      <dl className="facts">
        <dt>Tomtens area</dt>
        <dd>{formatArea(info.area / 1e6)}</dd>
        <dt>Byggnadsarea (BYA)</dt>
        <dd>{formatArea(info.bya / 1e6)}</dd>
        <dt>Andel av tomten</dt>
        <dd>{info.pct.toFixed(1).replace('.', ',')} %</dd>
        {info.maxBya != null && (
          <>
            <dt>Byggrätt kvar</dt>
            <dd className={info.bya > info.maxBya + 1 ? 'bad' : 'good'}>{formatArea((info.maxBya - info.bya) / 1e6)}</dd>
          </>
        )}
      </dl>
      <h4 className="plot-h">Detaljplanen</h4>
      <NumberField
        label="Minsta avstånd till tomtgräns"
        value={(plot.minDist ?? DEFAULT_MIN_DIST) / 1000}
        unit="m"
        decimals={1}
        onCommit={(v) => set({ minDist: Math.round(v * 1000) === DEFAULT_MIN_DIST ? undefined : Math.round(v * 1000) })}
      />
      <label className="field">
        <span>Byggrätt</span>
        <select
          value={rule}
          onChange={(e) => {
            const v = e.target.value;
            set(v === 'm2' ? { maxBya: 200, maxPct: undefined } : v === 'pct' ? { maxPct: 25, maxBya: undefined } : { maxBya: undefined, maxPct: undefined });
          }}
        >
          <option value="none">Inte angiven</option>
          <option value="m2">Största byggnadsarea i m²</option>
          <option value="pct">Andel av tomten i %</option>
        </select>
      </label>
      {rule === 'm2' && <NumberField label="Största byggnadsarea" value={plot.maxBya ?? 0} unit="m²" onCommit={(v) => set({ maxBya: v })} />}
      {rule === 'pct' && <NumberField label="Största andel av tomten" value={plot.maxPct ?? 0} unit="%" onCommit={(v) => set({ maxPct: Math.min(100, v) })} />}
      <p className="note">Lämna tomt det som detaljplanen inte säger något om.</p>
      <OptField label="Högsta nockhöjd" unit="m" value={mOpt(plot.maxNock)} onCommit={(v) => set({ maxNock: v == null ? undefined : Math.round(v * 1000) })} />
      <OptField label="Högsta totalhöjd" unit="m" value={mOpt(plot.maxTotal)} onCommit={(v) => set({ maxTotal: v == null ? undefined : Math.round(v * 1000) })} />
      <div className="field">
        <span>Takvinkel</span>
        <span className="row">
          <OptInput value={plot.pitchMin == null ? '' : String(plot.pitchMin)} placeholder="från" onCommit={(v) => set({ pitchMin: v ?? undefined })} />
          –
          <OptInput value={plot.pitchMax == null ? '' : String(plot.pitchMax)} placeholder="till" onCommit={(v) => set({ pitchMax: v ?? undefined })} />
          °
        </span>
      </div>
      <OptField label="Högsta antal våningar" unit="st" value={plot.maxFloors == null ? '' : String(plot.maxFloors)} onCommit={(v) => set({ maxFloors: v == null ? undefined : Math.round(v) })} />
      {h && (
        <dl className="facts">
          <dt>Husets nockhöjd</dt>
          <dd className={plot.maxNock != null ? (h.nock > plot.maxNock + 1 ? 'bad' : 'good') : undefined}>{formatM(h.nock)}</dd>
          {h.total > h.nock + 1 && (
            <>
              <dt>Totalhöjd (skorsten)</dt>
              <dd className={plot.maxTotal != null ? (h.total > plot.maxTotal + 1 ? 'bad' : 'good') : undefined}>{formatM(h.total)}</dd>
            </>
          )}
          <dt>Takvinkel</dt>
          <dd>{h.pitch == null ? 'platt tak' : `${h.pitch}°`}</dd>
          <dt>Våningar</dt>
          <dd className={plot.maxFloors != null ? (h.floors > plot.maxFloors ? 'bad' : 'good') : undefined}>{h.floors} st</dd>
        </dl>
      )}
      <p className="note">Höjderna räknas från medelmarknivån, marken invid husets hörn i snitt.</p>
      <div className="field">
        <span>Prickmark (får inte bebyggas)</span>
      </div>
      {(plot.prick ?? []).map((p, i) => (
        <div key={i} className="row wrap plot-prick">
          <select
            value={p.side}
            onChange={(e) => set({ prick: (plot.prick ?? []).map((x, j) => (j === i ? { ...x, side: Number(e.target.value) } : x)) })}
          >
            {info.sides.map((s) => (
              <option key={s.index} value={s.index}>
                Sida {s.index + 1}
                {sideName(house, s.from, s.to) ? ' mot ' + sideName(house, s.from, s.to) : ''} ({formatM(s.length)})
              </option>
            ))}
          </select>
          <OptInput
            value={String(p.depth / 1000)}
            onCommit={(v) => v != null && v > 0 && set({ prick: (plot.prick ?? []).map((x, j) => (j === i ? { ...x, depth: Math.round(v * 1000) } : x)) })}
          />
          m in
          <button title="Ta bort prickmarken" onClick={() => set({ prick: (plot.prick ?? []).filter((_, j) => j !== i) })}>
            ✕
          </button>
        </div>
      ))}
      <button onClick={() => set({ prick: [...(plot.prick ?? []), { side: 0, depth: 6000 }] })}>+ Prickmark längs en gräns</button>
      <p className="note">
        Prickmark är ofta en remsa längs gatan, t.ex. 6 m. Välj vilken sida av tomten den ligger mot och hur djup den är. Den syns prickad på
        ritningen och situationsplanen.
      </p>

      <h4 className="plot-h">Avstånd till gränserna</h4>
      {info.empty ? (
        <p className="note">Rita huset först.</p>
      ) : (
        <dl className="facts">
          {info.sides.map((s) => (
            <FactRow
              key={s.index}
              label={`Sida ${s.index + 1}${sideName(house, s.from, s.to) ? ' mot ' + sideName(house, s.from, s.to) : ''} (${formatM(s.length)})`}
              value={formatM(s.d)}
              bad={s.tooClose}
            />
          ))}
        </dl>
      )}
      {warns.map((t, i) => (
        <p key={i} className="warn">
          {t}
        </p>
      ))}

      <div className="field plot-turn">
        <span>Vrid tomten</span>
        <div className="row wrap">
          {[-5, -1, 1, 5].map((g) => (
            <button key={g} onClick={() => set({ pts: rotatePlot(plot.pts, g) })} title={`Vrid tomtgränsen ${Math.abs(g)}° ${g < 0 ? 'moturs' : 'medurs'}`}>
              {g < 0 ? '↺' : '↻'} {Math.abs(g)}°
            </button>
          ))}
        </div>
      </div>
      <div className="row wrap">
        <button className={tool === 'tomt' ? 'active' : ''} onClick={() => setTool('tomt')} title="Dra i hörnen eller i gränslinjerna">
          Ändra tomtgränsen
        </button>
        <button onClick={() => confirm('Ta bort tomtgränsen? (Du kan ångra med Ctrl+Z)') && applyHouse((h) => ({ ...h, plot: undefined }))}>
          Ta bort
        </button>
      </div>
      <p className="note">
        Avstånden mäts från väggarnas utsida. Situationsplanen finns bland ritningarna (knappen Ritningar …). Den som lämnas in med
        bygglovet ska ritas på kommunens nybyggnadskarta.
      </p>
    </>
  );
}

/** Tal som får lämnas tomt (= ingen bestämmelse) */
function OptInput({ value, placeholder, onCommit }: { value: string; placeholder?: string; onCommit: (v: number | null) => void }) {
  const [text, setText] = useState(value.replace('.', ','));
  const [was, setWas] = useState(value);
  if (was !== value) {
    setWas(value);
    setText(value.replace('.', ','));
  }
  return (
    <input
      className="opt-num"
      style={{ width: 64 }}
      value={text}
      placeholder={placeholder}
      inputMode="decimal"
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        const t = text.trim().replace(',', '.');
        if (t === '') return onCommit(null);
        const v = parseFloat(t);
        if (Number.isFinite(v) && v >= 0) onCommit(v);
        else setText(value.replace('.', ','));
      }}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}

function OptField({ label, unit, value, onCommit }: { label: string; unit: string; value: string; onCommit: (v: number | null) => void }) {
  return (
    <label className="field">
      <span>{label}</span>
      <span className="row">
        <OptInput value={value} placeholder="–" onCommit={onCommit} />
        {unit}
      </span>
    </label>
  );
}

function FactRow({ label, value, bad }: { label: string; value: string; bad: boolean }) {
  return (
    <>
      <dt>{label}</dt>
      <dd className={bad ? 'bad' : 'good'}>
        {bad ? '⚠ ' : '✓ '}
        {value}
      </dd>
    </>
  );
}
