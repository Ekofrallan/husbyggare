import { sortedFloors } from '../model/levels';
import { useStore } from '../store';

/** Våningsväljare uppe till vänster i ritytan */
export function FloorBar() {
  const house = useStore((s) => s.house);
  const floorId = useStore((s) => s.floorId);
  const { setFloor, addFloor } = useStore.getState();
  const floors = sortedFloors(house).reverse(); // översta först
  const hasBasement = house.floors.some((f) => f.level < 0);
  return (
    <div className="floorbar">
      <button className="add" onClick={() => addFloor('above')} title="Lägg till en våning ovanpå (ytterväggarna kopieras)">
        ＋ Våning ovan
      </button>
      {floors.map((f) => (
        <button key={f.id} className={f.id === floorId ? 'active' : ''} onClick={() => setFloor(f.id)}>
          {f.name}
        </button>
      ))}
      {!hasBasement && (
        <button className="add" onClick={() => addFloor('below')} title="Lägg till en källare (ytterväggarna kopieras)">
          ＋ Källare
        </button>
      )}
    </div>
  );
}
