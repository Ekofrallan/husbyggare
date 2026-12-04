import { FurnitureSymbol } from '../editor/FurnitureSymbol';
import { FURN_CAT_LABEL, FURNITURE, type FurnCat, type FurnDef } from '../model/furniture';
import { useStore } from '../store';

/** Katalogen som visas i panelen när verktyget Möbler är valt */
export function FurnitureCatalog() {
  const placeType = useStore((s) => s.placeType);
  const { startPlacing } = useStore.getState();
  const cats = Object.keys(FURN_CAT_LABEL) as FurnCat[];
  return (
    <section>
      <h3>Möbler</h3>
      <p className="note">Klicka på en möbel och sedan i ritningen – klicka igen för att ställa ut fler av samma sort. Q/E vrider, Alt ställer fritt utan att fästa mot vägg. Esc släpper möbeln, Esc igen eller V (Markera) avslutar.</p>
      {cats.map((c) => (
        <div key={c}>
          <h4 className="cat">{FURN_CAT_LABEL[c]}</h4>
          <div className="furn-grid">
            {FURNITURE.filter((f) => f.cat === c).map((f) => (
              <button key={f.type} className={`furn-item${placeType === f.type ? ' active' : ''}`} onClick={() => startPlacing(f.type)} title={`${f.name} – ${f.w / 10}×${f.d / 10} cm`}>
                <Icon def={f} />
                <span>{f.name}</span>
              </button>
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}

function Icon({ def }: { def: FurnDef }) {
  const m = Math.max(def.w, def.d) * 1.15;
  return (
    <svg viewBox={`${-m / 2} ${-m / 2} ${m} ${m}`} width={44} height={44}>
      <FurnitureSymbol
        f={{ id: 'icon', type: def.type, center: { x: 0, y: 0 }, rotation: 0, w: def.w, d: def.d, h: def.h, color: def.color }}
        px={(n) => (n * m) / 44}
      />
    </svg>
  );
}
