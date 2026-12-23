import { addBalconyDoor, BALC, balconies, BALCONY_RAILS, BALCONY_SUPPORTS, deleteBalcony, railOf, supportOf, updateBalcony } from '../model/balcony';
import type { Balcony } from '../model/types';
import { useStore } from '../store';
import { NumberField } from './fields';

const m2 = (v: number) => v.toFixed(1).replace('.', ',') + ' m²';
const m = (v: number) => (v / 1000).toFixed(1).replace('.', ',');
const lim = (v: number, a: number, b: number) => Math.max(a, Math.min(b, Math.round(v)));

type Size = Pick<Balcony, 'width' | 'depth' | 'support' | 'rail'>;

function Choices({ v, set }: { v: Size; set: (p: Partial<Size>) => void }) {
  const sup = v.support ?? 'stolpar';
  return (
    <>
      <div className="row two">
        <NumberField label="Bredd" value={v.width} unit="mm" min={BALC.minW} onCommit={(x) => set({ width: lim(x, BALC.minW, BALC.maxW) })} />
        <NumberField label="Djup" value={v.depth} unit="mm" min={BALC.minD} onCommit={(x) => set({ depth: lim(x, BALC.minD, BALC.maxD) })} />
      </div>
      <div className="field">
        <span>Bärs av</span>
        <div className="row wrap">
          {BALCONY_SUPPORTS.map((o) => (
            <button key={o.id} className={sup === o.id ? 'active' : ''} onClick={() => set({ support: o.id })} title={o.hint}>
              {o.label}
            </button>
          ))}
        </div>
      </div>
      <p className="note">{BALCONY_SUPPORTS.find((o) => o.id === sup)!.hint}</p>
      <div className="field">
        <span>Räcke</span>
        <div className="row wrap">
          {BALCONY_RAILS.map((o) => (
            <button key={o.id} className={(v.rail ?? 'spjalor') === o.id ? 'active' : ''} onClick={() => set({ rail: o.id })}>
              {o.label}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

/** Panelen för en markerad balkong */
export function BalconyProps({ id }: { id: string }) {
  const house = useStore((s) => s.house);
  const s = useStore.getState;
  const x = balconies(house).find((q) => q.b.id === id);
  if (!x) return null;
  const { b } = x;
  const set = (p: Partial<Size>) => {
    s().apply((f) => updateBalcony(f, id, p));
    useStore.setState({ balcSize: { width: b.width, depth: b.depth, support: supportOf(b), rail: railOf(b), ...p } });
  };
  const withDoor = !x.problem && !x.doors.length ? addBalconyDoor(x) : null;
  return (
    <section>
      <h3>Balkong</h3>
      {x.problem && <p className="warn">{x.problem}</p>}
      {x.warnings.map((w) => (
        <p key={w} className="warn">
          {w}
        </p>
      ))}
      {!x.problem && !x.doors.length && (withDoor ? <button onClick={() => s().apply(() => withDoor.floor)}>{withDoor.swap ? 'Byt fönstret mot en dörr' : 'Sätt in en dörr'}</button> : <p className="note">En dörr får inte plats. Gör balkongen bredare eller flytta den.</p>)}
      <Choices v={b} set={set} />
      {!x.problem && (
        <p className="note">
          {m2(x.area)} golv, {m(x.z - (x.posts[0]?.z0 ?? 0))} m över {x.posts.length ? 'marken' : 'entréplanets golv'}.
          {x.posts.length > 0 && ` ${x.posts.length} stolpar med plintar.`} Räcket är 1,1 m högt. Konstruktören bestämmer reglar, stolpar och infästning.
        </p>
      )}
      <div className="row" style={{ marginTop: 10 }}>
        <button
          className="danger"
          onClick={() => {
            s().apply((f) => deleteBalcony(f, id));
            s().setSelection(null);
          }}
        >
          Ta bort balkongen
        </button>
      </div>
      <p className="note">Dra balkongen i ritningen för att flytta den längs huset, eller dra i handtagen på kanterna för att ändra måtten.</p>
    </section>
  );
}

/** Panelen när verktyget Balkong är valt */
export function BalconyTool() {
  const size = useStore((s) => s.balcSize);
  const house = useStore((s) => s.house);
  const list = balconies(house);
  return (
    <section>
      <h3>Ny balkong</h3>
      <Choices v={size} set={(p) => useStore.setState({ balcSize: { ...size, ...p } })} />
      <p className="note">Stå på övervåningen och klicka vid den yttervägg där balkongen ska sitta.</p>
      {list.length > 0 && (
        <ul className="room-list">
          {list.map((x) => (
            <li
              key={x.b.id}
              onClick={() => {
                const s = useStore.getState();
                if (s.floorId !== x.floor.id) s.setFloor(x.floor.id);
                s.setSelection({ kind: 'balcony', id: x.b.id });
              }}
            >
              {x.problem || x.warnings.length ? '⚠ ' : ''}
              {m(x.b.width)} × {m(x.b.depth)} m, {x.floor.name}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
