// Tomten i panelen under Hus: rita eller skapa tomtgränsen, fastighetsbeteckning, detaljplanens
// krav (minsta avstånd och byggrätt) och hur huset står i förhållande till dem.
import { useState } from 'react';
import { formatArea, formatM } from '../editor/format';
import { compassName, planBearing } from '../model/north';
import { DEFAULT_MIN_DIST, houseFootprint, plotCheck, plotWarnings, rectPlot, rotatePlot } from '../model/plot';
import type { House, Plot } from '../model/types';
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

  const warns = plotWarnings(house);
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
