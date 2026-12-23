// Panelens del för spisen och hällen med inbyggd fläkt: byt mellan dem, välj kolfilter eller kanal ut,
// och se vad som följer med (ugn, kanal, tilluft, el).
import { hasFireplace, hobDuct, hobVent, hoodsAbove, onSlab, ovenNear } from '../construction/hobduct';
import { furnDef } from '../model/furniture';
import { deleteFurniture, updateFurniture } from '../model/ops';
import { activeFloor, useStore } from '../store';
import type { Floor, Furniture } from '../model/types';

export function HobSection({ f }: { f: Furniture }) {
  const house = useStore((s) => s.house);
  const floor = useStore(activeFloor);
  const { apply } = useStore.getState();
  const swap = (type: string) =>
    apply((fl: Floor) => {
      const def = furnDef(type)!;
      const clean = type === 'hallflakt' ? hoodsAbove(fl, f).reduce((x, m) => deleteFurniture(x, m.id), fl) : fl;
      return updateFurniture(clean, f.id, { type, h: def.h, color: def.color, hobVent: undefined });
    });

  if (f.type === 'spis')
    return (
      <>
        <button onClick={() => swap('hallflakt')}>Byt till häll med inbyggd fläkt</button>
        <p className="note">Fläkten sitter då i hällen och ingen kåpa behövs. Hällen har ingen ugn, så lägg till Högskåp med ugn också.</p>
      </>
    );

  const out = hobVent(f) === 'ut';
  const duct = out ? hobDuct(floor, f) : null;
  const hoods = hoodsAbove(floor, f);
  return (
    <>
      <label className="field">
        <span>Fläktens luft</span>
        <select
          value={hobVent(f)}
          onChange={(e) => {
            e.target.blur();
            const v = e.target.value === 'ut' ? 'ut' : undefined;
            apply((fl: Floor) => updateFurniture(fl, f.id, { hobVent: v }));
          }}
        >
          <option value="kolfilter">Kolfilter (luften tillbaka i köket)</option>
          <option value="ut">Kanal ut genom väggen</option>
        </select>
      </label>
      {!out && <p className="note">Ingen kanal behövs. Filtret tar lukten men inte fukten, så kökets vanliga frånluft behövs. Filtren måste bytas eller förnyas ibland.</p>}
      {out && duct && (
        <p className="note">
          Kanalen går under golvet till närmaste yttervägg, ca {(duct.length / 1000).toFixed(1).replace('.', ',')} m.{' '}
          {onSlab(house, floor) ? 'Den måste ligga på plats innan plattan gjuts.' : 'Den ska få plats i bjälklaget och helst gå längs med bjälkarna.'} När fläkten går behöver lika mycket luft komma in utifrån. Den får inte kopplas till
          ventilationsaggregatet om inte tillverkaren tillåter det.
        </p>
      )}
      {out && !duct && <p className="warn">Det finns ingen fri yttervägg att dra kanalen till. Välj kolfilter eller flytta hällen.</p>}
      {out && hasFireplace(house) && <p className="warn">Huset har en eldstad. Fläkten kan suga in rök i huset om det inte kommer in nog med luft. Prata med sotaren och ventilationsfirman, eller välj kolfilter.</p>}
      {f.w < 600 && <p className="warn">Skåpet är smalare än 60 cm. Hällar med fläkt brukar kräva minst ett 60 cm brett skåp.</p>}
      {!ovenNear(floor, f) && <p className="warn">Det finns ingen ugn i rummet. Lägg till Högskåp med ugn och mikro, under Kök bland möblerna.</p>}
      {hoods.length > 0 && (
        <>
          <p className="warn">Det hänger en köksfläkt ovanför. Den behövs inte.</p>
          <button onClick={() => apply((fl: Floor) => hoods.reduce((x, m) => deleteFurniture(x, m.id), fl))}>Ta bort köksfläkten ovanför</button>
        </>
      )}
      <p className="note">Fläkten går ner ungefär 22 cm i skåpet, så översta lådan blir lägre eller försvinner. Måtten skiljer mellan modeller.</p>
      <button onClick={() => swap('spis')}>Byt till vanlig spis</button>
    </>
  );
}
