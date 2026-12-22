import { useMemo, useState } from 'react';
import { buildPlanDrawing } from '../drawing/plan';
import { bboxOf } from '../drawing/primitives';
import { primToSvg } from '../drawing/svg';
import { isDirty, unlinkHouse, useRemote } from '../io/server';
import { houseAreas } from '../model/areas';
import { sortedFloors } from '../model/levels';
import { detectRooms } from '../model/rooms';
import { TEMPLATES } from '../model/templates';
import type { House } from '../model/types';
import { emptyHouse, useStore } from '../store';

/** Skalan som linjernas tjocklek räknas efter i de små bilderna */
const S = 150;

/** Liten planritning av varje våning, utan mått och texter */
function thumbs(house: House) {
  return sortedFloors(house).map((f) => {
    const prims = buildPlanDrawing(f, detectRooms(f), S, house, { furniture: true }).prims.filter((p) => p.layer !== 'MATT' && p.layer !== 'TEXT');
    const b = bboxOf(prims, S);
    return {
      name: f.name,
      viewBox: `${b.minX - 100} ${b.minY - 100} ${b.maxX - b.minX + 200} ${b.maxY - b.minY + 200}`,
      svg: prims.map((p) => primToSvg(p, S)).join(''),
    };
  });
}

/** Nytt hus: ett tomt papper eller en av mallarna */
export function NewHouseDialog({ onClose }: { onClose: () => void }) {
  const [furniture, setFurniture] = useState(true);
  const house = useStore((s) => s.house);
  const link = useRemote((s) => s.link);
  const unsaved = isDirty(house, link);

  const cards = useMemo(
    () =>
      TEMPLATES.map((t) => {
        const h = t.build();
        const a = houseAreas(h);
        const bedrooms = h.floors.flatMap((f) => detectRooms(f)).filter((r) => r.type === 'sovrum').length;
        return { t, plans: thumbs(h), facts: `Boarea ca ${Math.round(a.total.boa)} m² · tar ca ${Math.round(a.bya)} m² av tomten · ${bedrooms} sovrum` };
      }),
    [],
  );

  const start = (h: House) => {
    useStore.getState().load(h);
    // Det nya huset är inte kopplat till huset på servern, så det kan inte skrivas över av misstag
    unlinkHouse();
    setTimeout(() => useStore.getState().fitView(), 0);
    onClose();
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal new-house">
        <header>
          <h2>Nytt hus</h2>
          <button onClick={onClose}>Stäng</button>
        </header>
        <p className="note">Börja med ett tomt papper, eller utgå från en mall och ändra den som du vill.</p>
        {unsaved && (
          <p className="warn">
            ”{house.name}” har ändringar som inte är sparade. Spara först om du vill ha dem kvar. Du kan också ångra med Ctrl+Z efteråt.
          </p>
        )}
        <div className="template-grid">
          {cards.map(({ t, plans, facts }) => (
            <button key={t.id} className="template-card" onClick={() => start(t.build(furniture))}>
              <span className="template-plans">
                {plans.map((p) => (
                  <span key={p.name}>
                    <svg viewBox={p.viewBox} aria-hidden="true" dangerouslySetInnerHTML={{ __html: p.svg }} />
                    {plans.length > 1 && <small>{p.name}</small>}
                  </span>
                ))}
              </span>
              <b>{t.name}</b>
              <span>{t.text}</span>
              <small>{facts}</small>
            </button>
          ))}
        </div>
        <div className="row" style={{ alignItems: 'center' }}>
          <label className="check">
            <input type="checkbox" checked={furniture} onChange={(e) => setFurniture(e.target.checked)} /> Med möbler i mallen
          </label>
          <span style={{ flex: 1 }} />
          <button onClick={() => start(emptyHouse())}>Tomt papper</button>
        </div>
      </div>
    </div>
  );
}
