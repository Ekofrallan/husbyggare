import { useMemo } from 'react';
import { EL_LABEL, electricPoints } from '../construction/electrical';
import { moveElPoint, removeElPoint, resetEl } from '../model/elops';
import type { ElKind } from '../model/types';
import { activeFloor, useStore } from '../store';
import { NumberField } from './fields';

const KINDS: { id: ElKind | null; label: string; icon: string }[] = [
  { id: null, label: 'Flytta / markera', icon: '↖' },
  { id: 'uttag', label: 'Vägguttag', icon: '⊖' },
  { id: 'brytare', label: 'Strömbrytare', icon: '⊘' },
  { id: 'lampa', label: 'Taklampa', icon: '⊗' },
];

/** Panelen för El-verktyget: välj vad som ska sättas ut, ändra markerad punkt, återställ */
export function ElPanel() {
  const house = useStore((s) => s.house);
  const floor = useStore(activeFloor);
  const placeEl = useStore((s) => s.placeEl);
  const selection = useStore((s) => s.selection);
  const points = useMemo(() => electricPoints(house).filter((p) => p.floorId === floor.id), [house, floor.id]);
  const sel = selection?.kind === 'el' ? points.find((p) => p.key === selection.key) : undefined;
  const { setPlaceEl, apply, setSelection } = useStore.getState();
  const count = (k: ElKind) => points.filter((p) => p.kind === k && !p.out).length;
  const edits = (floor.el?.added?.length ?? 0) + (floor.el?.removed?.length ?? 0);

  return (
    <section>
      <h3>El på {floor.name.toLowerCase()}</h3>
      <p className="note">
        Uttag, strömbrytare och taklampor placeras ut automatiskt. Dra i en symbol för att flytta den, markera och tryck
        Delete för att ta bort, eller välj en typ nedan och klicka i ritningen för att lägga till.
      </p>
      <div className="el-kinds">
        {KINDS.map((k) => (
          <button key={k.label} className={placeEl === k.id ? 'active' : ''} onClick={() => setPlaceEl(k.id)}>
            <span className="icon">{k.icon}</span>
            {k.label}
          </button>
        ))}
      </div>
      <p className="note">
        {count('uttag')} uttag · {count('brytare')} strömbrytare · {count('lampa')} taklampor
      </p>

      {sel && (
        <div className="el-selected">
          <h4>{sel.name}</h4>
          <p className="note">{sel.source === 'auto' ? 'Automatiskt placerad' : 'Egen'}</p>
          {(sel.kind !== 'lampa' || sel.out) && (
            <NumberField
              label="Höjd över golvet"
              value={sel.z}
              unit="mm"
              min={100}
              onCommit={(v) => {
                let id = '';
                apply((f) => {
                  const r = moveElPoint(f, sel, { z: v });
                  id = r.id;
                  return r.floor;
                });
                if (id) setSelection({ kind: 'el', key: `user:${id}` });
              }}
            />
          )}
          <button
            className="danger"
            onClick={() => {
              apply((f) => removeElPoint(f, sel));
              setSelection(null);
            }}
          >
            Ta bort {EL_LABEL[sel.kind].toLowerCase()}
          </button>
        </div>
      )}

      {edits > 0 && (
        <button
          style={{ marginTop: 10 }}
          onClick={() => {
            apply(resetEl);
            setSelection(null);
          }}
        >
          Återställ automatisk el på {floor.name.toLowerCase()}
        </button>
      )}
      <p className="note">Hela elen (kablar, central och materiallista) syns i 3D under Visa → El.</p>
    </section>
  );
}
