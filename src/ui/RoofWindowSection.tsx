import { useMemo } from 'react';
import { rafterFit } from '../construction/roofLayer';
import { isBeamTruss, roofSettings } from '../model/roof';
import { deleteRoofWindow, ROOF_WINDOW_OPENINGS, ROOF_WINDOW_SIZES, roofGlass, roofWindows, updateRoofWindow } from '../model/roofwindow';
import type { RoofWindow, RoofWindowOpening } from '../model/types';
import { useStore } from '../store';
import { NumberField } from './fields';

const cm = (v: number) => String(Math.round(v) / 10).replace('.', ',');
const m = (v: number) => (v / 1000).toFixed(1).replace('.', ',');

/** Storlek och öppning */
function Choices({ v, set }: { v: { width: number; length: number; opens?: RoofWindowOpening }; set: (p: Partial<RoofWindow>) => void }) {
  return (
    <>
      <label className="field">
        <span>Storlek (bredd × längd uppför taket)</span>
        <select
          value={`${v.width}x${v.length}`}
          onChange={(e) => {
            e.target.blur();
            const [width, length] = e.target.value.split('x').map(Number);
            set({ width, length });
          }}
        >
          {!ROOF_WINDOW_SIZES.some(([w, l]) => w === v.width && l === v.length) && (
            <option value={`${v.width}x${v.length}`}>
              {cm(v.width)} × {cm(v.length)} cm (eget mått)
            </option>
          )}
          {ROOF_WINDOW_SIZES.map(([w, l]) => (
            <option key={`${w}x${l}`} value={`${w}x${l}`}>
              {cm(w)} × {cm(l)} cm
            </option>
          ))}
        </select>
      </label>
      <div className="field">
        <span>Öppnas</span>
        <div className="row wrap">
          {ROOF_WINDOW_OPENINGS.map((o) => (
            <button key={o.id} className={(v.opens ?? 'vrid') === o.id ? 'active' : ''} onClick={() => set({ opens: o.id })}>
              {o.label}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

/** Panelen för ett markerat takfönster */
export function RoofWindowProps({ id }: { id: string }) {
  const house = useStore((s) => s.house);
  const dragging = useStore((s) => !!s.transientBase);
  const s = useStore.getState;
  const w = roofWindows(house).find((x) => x.rw.id === id);
  // Medan man drar räknas takstolarna inte om (det tar tid)
  const fit = useMemo(() => (w && !w.problem && !dragging ? rafterFit(house, w) : null), [house, w, dragging]);
  if (!w) return null;
  const { rw } = w;
  const beam = isBeamTruss(roofSettings(house).truss);
  const [rafters, one] = beam ? ['takbjälkarna', 'takbjälke'] : ['takstolarna', 'takstol'];
  const set = (p: Partial<RoofWindow>) => {
    s().apply((f) => updateRoofWindow(f, id, p));
    useStore.setState({ roofWinSize: { width: p.width ?? rw.width, length: p.length ?? rw.length, opens: p.opens ?? rw.opens } });
  };
  return (
    <section>
      <h3>Takfönster</h3>
      {w.problem && <p className="warn">{w.problem}</p>}
      <Choices v={rw} set={set} />
      <div className="row two">
        <NumberField label="Bredd" value={rw.width} unit="mm" min={300} onCommit={(v) => set({ width: Math.min(2500, Math.max(300, v)) })} />
        <NumberField label="Längd" value={rw.length} unit="mm" min={300} onCommit={(v) => set({ length: Math.min(3000, Math.max(300, v)) })} />
      </div>
      {!w.problem && (
        <p className="note">
          Sitter i {w.room?.name.toLowerCase() || 'rummet'}, taklutning {Math.round(w.pitch)}°, {roofGlass(rw).toFixed(2).replace('.', ',')} m² glas. Öppningen i innertaket{' '}
          {w.high - w.low < 30 ? `är ${m(w.low)} m över golvet` : `går från ${m(w.low)} till ${m(w.high)} m över golvet`}.
          {w.shaft > 500 && ` Ljuset kommer ner genom ett ${m(w.shaft)} m djupt schakt från taket.`}
        </p>
      )}
      {fit &&
        (!fit.known && fit.cut === 0 ? (
          <p className="note">Sparrarna på den här delen av taket ritas inte ut, så appen vet inte om fönstret får plats mellan dem. Stäm av med konstruktören.</p>
        ) : fit.cut === 0 ? (
          <p className="note">✓ Fönstret får plats mellan {rafters}.</p>
        ) : (
          <>
            <p className="warn">
              Fönstret skär av {fit.cut} {fit.cut === 1 ? one : beam ? 'takbjälkar' : 'takstolar'}. Då behövs en avväxling som konstruktören dimensionerar.
              {fit.shift === null && fit.gap > 0 && fit.gap < rw.width && ` Mellan ${rafters} får ett fönster på högst ca ${Math.floor(fit.gap / 10)} cm plats.`}
            </p>
            {fit.shift !== null && (
              <button onClick={() => s().apply((f) => updateRoofWindow(f, id, { at: { x: Math.round(rw.at.x + w.a.x * fit.shift!), y: Math.round(rw.at.y + w.a.y * fit.shift!) } }))}>
                Placera mellan {rafters} ({Math.max(1, Math.round(Math.abs(fit.shift) / 10))} cm åt sidan)
              </button>
            )}
          </>
        ))}
      {w.low > 1200 && rw.opens === 'topp' && !w.problem && <p className="note">Underkanten sitter högre än 1,2 m, så fönstret räknas inte som utrymningsväg.</p>}
      <div className="row" style={{ marginTop: 10 }}>
        <button
          className="danger"
          onClick={() => {
            s().apply((f) => deleteRoofWindow(f, id));
            s().setSelection(null);
          }}
        >
          Ta bort takfönstret
        </button>
      </div>
      <p className="note">Dra fönstret i ritningen för att flytta det. Det syns i 3D när taket visas, på fasaderna och streckat på planritningen.</p>
    </section>
  );
}

/** Panelen när verktyget Takfönster är valt */
export function RoofWindowTool() {
  const size = useStore((s) => s.roofWinSize);
  return (
    <section>
      <h3>Nytt takfönster</h3>
      <Choices v={size} set={(p) => useStore.setState({ roofWinSize: { ...size, ...p } })} />
      <p className="note">Klicka i ritningen där fönstret ska sitta. Stå på våningen närmast under taket.</p>
      <RoofWindowList />
    </section>
  );
}

/** Alla takfönster i huset */
function RoofWindowList() {
  const house = useStore((s) => s.house);
  const list = roofWindows(house);
  if (!list.length) return null;
  return (
    <ul className="room-list">
      {list.map((w) => (
        <li
          key={w.rw.id}
          onClick={() => {
            const s = useStore.getState();
            if (s.floorId !== w.floor.id) s.setFloor(w.floor.id);
            s.setSelection({ kind: 'roofwin', id: w.rw.id });
          }}
        >
          {w.problem ? '⚠ ' : ''}
          {cm(w.rw.width)} × {cm(w.rw.length)} cm, {w.floor.name}
          {w.room ? `, ${w.room.name}` : ''}
        </li>
      ))}
    </ul>
  );
}

/** Rutan på fliken Tak */
export function RoofWindowsInRoofTab() {
  return (
    <div className="field">
      <span>Takfönster</span>
      <RoofWindowList />
      <button onClick={() => useStore.getState().setTool('takfonster')}>+ Lägg till takfönster</button>
    </div>
  );
}
