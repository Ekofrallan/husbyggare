import { useMemo } from 'react';
import { sortedFloors } from '../model/levels';
import { compassName } from '../model/north';
import { deleteSolar, faceYield, onFace, PANEL, resizeSolar, roofFaces, solarCount, solarGroups, solarPeak, solarYield, updateSolar, withFilledFace, type RoofFace } from '../model/solar';
import { useStore } from '../store';
import { MONTHS } from '../view3d/daylight';
import { NumberField } from './fields';

const n0 = (v: number) => Math.round(v).toLocaleString('sv-SE');
const n1 = (v: number) => v.toFixed(1).replace('.', ',');
/** Produktionen avrundad: den är en uppskattning */
const kwh = (v: number) => `${(Math.round(v / 10) * 10).toLocaleString('sv-SE')} kWh`;

const peakMonth = (month: number[], v: number) => `${kwh(v)} i ${MONTHS[month.indexOf(v)]}`;
const faceName = (f: RoofFace) => (f.rack ? 'Platt tak' : `Mot ${compassName(f.bearing)}`);

/** Panelen när verktyget Solceller är valt */
export function SolarTool() {
  const house = useStore((s) => s.house);
  const sel = useStore((s) => (s.selection?.kind === 'solar' ? s.selection.id : null));
  const dragging = useStore((s) => !!s.transientBase);
  const s = useStore.getState;
  const groups = solarGroups(house);
  // Medan man drar räknas produktionen inte om (det tar tid)
  const y = useMemo(() => (dragging ? null : solarYield(house)), [house, dragging]);
  const faces = useMemo(() => (dragging ? null : roofFaces(house).map((f) => ({ f, per: faceYield(house, f) }))), [house, dragging]);
  const best = faces?.length ? Math.max(...faces.map((x) => x.per)) : 0;
  const cur = groups.find((g) => g.f.id === sel);
  const count = solarCount(house);
  return (
    <section>
      <h3>Solceller</h3>
      {count > 0 && (
        <dl className="facts">
          <dt>Paneler</dt>
          <dd>
            {count} st, {n1(solarPeak(house))} kW
          </dd>
          <dt>Per år</dt>
          <dd>{y ? `ca ${kwh(y.year)}` : '…'}</dd>
          {y && (
            <>
              <dt>Skuggor</dt>
              <dd>{y.shade < 0.005 ? 'tar nästan inget' : `tar ca ${Math.max(1, Math.round(y.shade * 100))} %`}</dd>
              <dt>Mest</dt>
              <dd>{peakMonth(y.month, Math.max(...y.month))}</dd>
              <dt>Minst</dt>
              <dd>{peakMonth(y.month, Math.min(...y.month))}</dd>
            </>
          )}
        </dl>
      )}
      {solarPeak(house) > 15 && <p className="note">En vanlig villa brukar ha 8–15 kW. Med fler paneler säljs det mesta av elen, och det ger mindre än den el ni slipper köpa.</p>}

      {cur && (
        <>
          <h4>Markerad grupp</h4>
          {!cur.poly && <p className="warn">Gruppen ligger utanför taket. Dra tillbaka den.</p>}
          {cur.poly && !cur.on.length && <p className="warn">Ingen panel får plats här. Flytta gruppen in på takfallet.</p>}
          <p className="note">
            {cur.on.length} paneler mot {compassName(cur.bearing)}, lutning {Math.round(cur.tilt)}°{y && cur.on.length ? `. Ger ca ${kwh(y.byGroup.get(cur.f.id) ?? 0)} per år` : ''}.
            {cur.panels.some((p) => p.blocked) && ' Rutor utan plats, till exempel vid takets kant, skorstenen eller ett takfönster, hoppas över.'}
          </p>
          <div className="row two">
            <NumberField label="Paneler i bredd" value={cur.f.cols} unit="st" min={1} onCommit={(v) => s().applyHouse((h) => resizeSolar(h, cur.f.id, Math.min(60, Math.round(v)), cur.f.rows))} />
            <NumberField label="Rader" value={cur.f.rows} unit="st" min={1} onCommit={(v) => s().applyHouse((h) => resizeSolar(h, cur.f.id, cur.f.cols, Math.min(30, Math.round(v))))} />
          </div>
          <div className="row wrap">
            <button className={!cur.f.lying ? 'active' : ''} onClick={() => s().applyHouse((h) => updateSolar(h, cur.f.id, { lying: undefined }))}>
              Stående
            </button>
            <button className={cur.f.lying ? 'active' : ''} onClick={() => s().applyHouse((h) => updateSolar(h, cur.f.id, { lying: true }))}>
              Liggande
            </button>
            {!!cur.f.off?.length && <button onClick={() => s().applyHouse((h) => updateSolar(h, cur.f.id, { off: undefined }))}>Lägg tillbaka borttagna</button>}
          </div>
          <div className="row" style={{ marginTop: 8 }}>
            <button
              className="danger"
              onClick={() => {
                s().applyHouse((h) => deleteSolar(h, cur.f.id));
                s().setSelection(null);
              }}
            >
              Ta bort gruppen
            </button>
          </div>
        </>
      )}

      <h4>Takfallen</h4>
      {faces && !faces.length && <p className="note">Det finns inget takfall som är stort nog. Rita huset och välj en taktyp först.</p>}
      {faces?.map(({ f, per }) => {
        const mine = groups.filter((g) => onFace(f, g));
        const used = mine.reduce((a, g) => a + g.on.length, 0);
        return (
          <div key={f.key} className="field">
            <span>
              {faceName(f)}
              {f.rack ? '' : `, ${Math.round(f.tilt)}°`}, {Math.round(f.area)} m²
            </span>
            <small>
              {f.rack ? `Panelerna ställs upp ${Math.round(f.tilt)}° mot ${compassName(f.bearing)}. ` : ''}
              {n0(per / 10) + '0'} kWh per kW och år{per < best * 0.995 ? ` (${Math.round((per / best) * 100)} % av bästa takfallet)` : faces.filter((x) => x.per >= best * 0.995).length === 1 && faces.length > 1 ? ' (bäst)' : ''}
              {used ? `. ${used} paneler nu.` : '.'}
            </small>
            <div className="row wrap" style={{ marginTop: 4 }}>
              <button
                onClick={() => {
                  const r = withFilledFace(house, f);
                  if (!r) return alert('Ingen panel får plats på det här takfallet.');
                  s().applyHouse(() => r.house);
                  s().setSelection({ kind: 'solar', id: r.id });
                }}
              >
                {used ? 'Fyll om takfallet' : 'Fyll takfallet'}
              </button>
              {mine.length > 0 && mine[0].f.id !== sel && <button onClick={() => s().setSelection({ kind: 'solar', id: mine[0].f.id })}>Markera</button>}
              {mine.length > 0 && (
                <button
                  onClick={() => {
                    s().applyHouse((h) => mine.reduce((x, g) => deleteSolar(x, g.f.id), h));
                    s().setSelection(null);
                  }}
                >
                  Töm
                </button>
              )}
            </div>
          </div>
        );
      })}
      <p className="note">
        Räknat med paneler på {PANEL.watt} W ({n1(PANEL.w / 1000)} × {n1(PANEL.l / 1000)} m), medelväder på orten under fliken Bygg och husets väderstreck. Träd, skorstenar och andra takdelar på ritningen skuggar, men inte
        grannhus, skog utanför tomten eller snö. Kostnaden finns under Resultat, och vad elen är värd under Budget.
      </p>
      <button onClick={() => s().setTool('select')}>Klar</button>
    </section>
  );
}

/** Rutan på fliken Tak */
export function SolarInRoofTab() {
  const house = useStore((s) => s.house);
  const count = solarCount(house);
  return (
    <div className="field">
      <span>Solceller</span>
      {count > 0 && (
        <small>
          {count} paneler, {n1(solarPeak(house))} kW
        </small>
      )}
      <button
        onClick={() => {
          const s = useStore.getState();
          // Taket visas i 3D när den översta våningen är vald
          const top = sortedFloors(house).at(-1);
          if (top && top.id !== s.floorId) s.setFloor(top.id);
          s.setTool('solceller');
        }}
      >
        {count ? 'Ändra solcellerna' : '+ Lägg till solceller'}
      </button>
    </div>
  );
}
