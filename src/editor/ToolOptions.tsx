// Verktygets underval (väggtyp, dörrtyp, grundtyp) – en list längst ner i ritytan, ovanför
// hjälptexten, så att verktygsraden överst inte växer när man byter verktyg.
import { WALL_PRESETS } from '../model/defaults';
import { FOUNDATION_KINDS } from '../model/foundations';
import { PAVING_KINDS, PAVING_MATS } from '../model/paving';
import { isBasement } from '../model/levels';
import type { WallKind } from '../model/types';
import { activeFloor, useStore } from '../store';

export function ToolOptions() {
  const tool = useStore((s) => s.tool);
  const wallKind = useStore((s) => s.wallKind);
  const wallConcrete = useStore((s) => s.wallConcrete);
  const basement = useStore((s) => isBasement(s.house, activeFloor(s)));
  const doorKind = useStore((s) => s.doorKind);
  const foundationKind = useStore((s) => s.foundationKind);
  const pavingKind = useStore((s) => s.pavingKind);
  const pavingMat = useStore((s) => s.pavingMat);
  const s = useStore.getState;

  let title = '';
  let body: React.ReactNode = null;
  if (tool === 'wall' || tool === 'rect') {
    title = 'Väggtyp';
    body = (
      <>
        {(Object.keys(WALL_PRESETS) as WallKind[]).map((k) => (
          <button key={k} className={wallKind === k && !wallConcrete ? 'active' : ''} onClick={() => s().setWallKind(k)}>
            {WALL_PRESETS[k].label}
          </button>
        ))}
        {basement && (
          <button
            className={wallKind === 'innervagg' && wallConcrete ? 'active' : ''}
            onClick={() => s().setWallKind('innervagg', true)}
            title="Innervägg av betong, 200 mm – gjuten eller av betongelement"
          >
            Betongvägg
          </button>
        )}
      </>
    );
  } else if (tool === 'door') {
    title = 'Sort';
    body = (
      <>
        <button className={doorKind === 'dorr' ? 'active' : ''} onClick={() => s().setDoorKind('dorr')}>
          Slagdörr
        </button>
        <button className={doorKind === 'skjutdorr' ? 'active' : ''} onClick={() => s().setDoorKind('skjutdorr')}>
          Skjutdörr
        </button>
        <button className={doorKind === 'garageport' ? 'active' : ''} onClick={() => s().setDoorKind('garageport')}>
          Garageport
        </button>
        <button className={doorKind === 'oppning' ? 'active' : ''} onClick={() => s().setDoorKind('oppning')} title="Ett hål i väggen utan dörr">
          Öppning
        </button>
      </>
    );
  } else if (tool === 'grund') {
    title = 'Grund';
    body = FOUNDATION_KINDS.map((k) => (
      <button key={k.id} className={foundationKind === k.id ? 'active' : ''} onClick={() => s().setFoundationKind(k.id)} title={k.hint}>
        {k.label}
      </button>
    ));
  }
  else if (tool === 'uppfart' || tool === 'tomt') {
    title = 'Tomt';
    body = (
      <>
        <button className={tool === 'tomt' ? 'active' : ''} onClick={() => s().setTool('tomt')} title="Rita tomtgränsen och se husets avstånd till gränserna">
          Tomtgräns
        </button>
        <span className="tool-options-title">Yta</span>
        {PAVING_KINDS.map((k) => (
          <button key={k.id} className={tool === 'uppfart' && pavingKind === k.id ? 'active' : ''} onClick={() => s().setPavingKind(k.id)} title={k.hint}>
            {k.label}
          </button>
        ))}
        <span className="tool-options-title">Material</span>
        {PAVING_MATS.map((m) => (
          <button key={m.id} className={pavingMat === m.id ? 'active' : ''} onClick={() => s().setPavingMat(m.id)}>
            {m.label}
          </button>
        ))}
      </>
    );
  }
  if (!body) return null;
  return (
    <div className="tool-options">
      <span className="tool-options-title">{title}</span>
      {body}
    </div>
  );
}
