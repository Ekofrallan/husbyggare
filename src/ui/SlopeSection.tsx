// Markens lutning under fliken Hus: hur backen lutar, om huset står på en plan yta eller i suterräng,
// den plana ytans höjd, golvets höjd över havet och hur mycket jord som grävs bort och fylls på.
import { useEffect, useMemo, useState } from 'react';
import { earthworks, lowestBelow, SLOPE_DIRS, terrain } from '../model/terrain';
import type { SlopeSettings } from '../model/types';
import { useStore } from '../store';

const m = (mm: number, d = 1) => (mm / 1000).toLocaleString('sv-SE', { maximumFractionDigits: d, minimumFractionDigits: d });
const m3 = (v: number) => `${Math.round(v).toLocaleString('sv-SE')} m³`;

export function SlopeSection() {
  const house = useStore((s) => s.house);
  const applyHouse = useStore((s) => s.applyHouse);
  const s = house.slope;
  const set = (patch: Partial<SlopeSettings>) => applyHouse((h) => ({ ...h, slope: h.slope && { ...h.slope, ...patch } }));
  const T = useMemo(() => terrain(house), [house]);
  const E = useMemo(() => (T ? earthworks(T) : null), [T]);
  const cellar = lowestBelow(house) !== null;
  const [ffh, setFfh] = useState(s?.ffh !== undefined ? String(s.ffh).replace('.', ',') : '');
  useEffect(() => setFfh(s?.ffh !== undefined ? String(s.ffh).replace('.', ',') : ''), [s?.ffh]);

  return (
    <>
      <label className="field">
        <span>Markens lutning</span>
        <span className="north-row">
          <input
            type="range"
            min={0}
            max={25}
            step={1}
            value={s?.pct ?? 0}
            onChange={(e) => {
              const pct = Number(e.target.value);
              applyHouse((h) => ({ ...h, slope: pct ? { ...h.slope, pct, dir: h.slope?.dir ?? 180 } : undefined }));
            }}
          />
          <b>{s?.pct ?? 0} %</b>
          <span className="muted">{s ? `${m(s.pct * 100, 1)} m på 10 m` : 'plan mark'}</span>
        </span>
      </label>
      {s && (
        <>
          <label className="field">
            <span>Marken sluttar ner</span>
            <select value={s.dir} onChange={(e) => set({ dir: Number(e.target.value) })}>
              {SLOPE_DIRS.map((d) => (
                <option key={d.deg} value={d.deg}>
                  {d.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Huset i backen</span>
            <select value={s.mode === 'suterrang' && cellar ? 'suterrang' : 'plan'} onChange={(e) => set({ mode: e.target.value as SlopeSettings['mode'] })}>
              <option value="plan">På en plan yta (schakt och fyllning)</option>
              <option value="suterrang" disabled={!cellar}>
                Suterräng (källaren öppen nedför){cellar ? '' : ' – rita en källare först'}
              </option>
            </select>
            <span className="muted">
              {T?.suterrang
                ? `Marken ligger i höjd med källarens golv nedför och sluttar längs gavlarna. Källarväggen nedför står ovan mark och kan få fönster och dörr.`
                : 'Huset och uppfarten står på en plan yta. Uppför grävs backen bort, nedför fylls det på, och slänter 1:2 går ut mot den befintliga marken.'}
            </span>
          </label>
          <label className="field">
            <span>Den plana ytan mot befintlig mark</span>
            <span className="north-row">
              <input type="range" min={-1500} max={1500} step={100} value={s.lift ?? 0} onChange={(e) => set({ lift: Number(e.target.value) || undefined })} />
              <b>{(s.lift ?? 0) > 0 ? '+' : ''}{m(s.lift ?? 0)} m</b>
              <span className="muted">{(s.lift ?? 0) === 0 ? 'mitt i backen' : (s.lift ?? 0) > 0 ? 'högre: mer fyllning' : 'lägre: mer schakt'}</span>
            </span>
          </label>
          <label className="field">
            <span>Golvets höjd över havet (valfritt)</span>
            <span className="input-unit">
              <input
                value={ffh}
                placeholder="t.ex. 45,30"
                inputMode="decimal"
                onChange={(e) => setFfh(e.target.value)}
                onBlur={() => {
                  const v = parseFloat(ffh.replace(',', '.'));
                  set({ ffh: Number.isFinite(v) ? Math.round(v * 100) / 100 : undefined });
                }}
                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              />
              <span>m</span>
            </span>
            <span className="muted">Från nybyggnadskartan. Då står höjderna på ritningarna i meter över havet.</span>
          </label>
          {E && (
            <dl className="facts">
              <dt>Grävs bort</dt>
              <dd>
                {m3(E.cut)}
                {E.maxCut > 50 ? `, upp till ${m(E.maxCut)} m djupt` : ''}
              </dd>
              <dt>Fylls på</dt>
              <dd>
                {m3(E.fill)}
                {E.maxFill > 50 ? `, upp till ${m(E.maxFill)} m högt` : ''}
              </dd>
              <dt>{E.cut > E.fill * 1.1 ? 'Över att köra bort' : 'Att köpa in'}</dt>
              <dd>{m3(E.cut > E.fill * 1.1 ? (E.cut - E.fill * 1.1) * 1.2 : E.fill * 1.1 - E.cut)}</dd>
              <dt>Slänter</dt>
              <dd>
                {m(E.slantUp)} m uppför, {m(E.slantDown)} m nedför
              </dd>
            </dl>
          )}
          <p className="muted small">
            Mängderna är ungefärliga (räknat i ett tvärsnitt längs lutningen) och finns med i kalkylen under Grund. Källarens eget schakt räknas för sig.
          </p>
        </>
      )}
    </>
  );
}
