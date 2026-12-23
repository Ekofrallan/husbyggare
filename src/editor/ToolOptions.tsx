// Verktygets underval (väggtyp, dörrtyp, grundtyp) – en egen rad direkt under verktygsraden, med
// valen under det valda verktyget och en liten pil upp mot knappen, så att det syns var de hör hemma.
import { WALL_PRESETS } from '../model/defaults';
import { FOUNDATION_KINDS } from '../model/foundations';
import { PAVING_KINDS, PAVING_MATS } from '../model/paving';
import { isBasement } from '../model/levels';
import type { WallKind } from '../model/types';
import { activeFloor, useStore } from '../store';
import { useLayoutEffect, useRef, useState } from 'react';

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
  const barRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ pad: number; arrow: number | null } | null>(null);
  // Lägg valen under det valda verktyget (så långt det får plats) och pilen mitt under knappen
  useLayoutEffect(() => {
    const place = () => {
      const bar = barRef.current, inner = innerRef.current;
      const btn = document.querySelector('.toolbar button.tool.active');
      if (!bar || !inner || !btn) return setPos(null);
      // Mät valens naturliga bredd (utan förskjutning) innan de placeras
      inner.style.marginLeft = '0px';
      const b = bar.getBoundingClientRect(), r = btn.getBoundingClientRect();
      const pad = Math.max(10, Math.min(r.left - b.left - 4, b.width - inner.offsetWidth - 12));
      inner.style.marginLeft = `${pad - 10}px`;
      const arrow = r.left - b.left + r.width / 2;
      // Knappen kan vara utrullad ur bild i en smal verktygsrad – då ingen pil
      setPos({ pad, arrow: arrow > 8 && arrow < b.width - 8 ? arrow : null });
    };
    place();
    const tb = document.querySelector('.toolbar');
    window.addEventListener('resize', place);
    tb?.addEventListener('scroll', place);
    return () => {
      window.removeEventListener('resize', place);
      tb?.removeEventListener('scroll', place);
    };
  }, [tool, wallKind, doorKind, foundationKind, pavingKind, pavingMat, basement]);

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
        <button className={doorKind === 'pardorr' ? 'active' : ''} onClick={() => s().setDoorKind('pardorr')} title="Dubbel dörr med två dörrblad som öppnas från mitten, t.ex. en bred entrédörr">
          Pardörr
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
  } else if (tool === 'window' || tool === 'takfonster') {
    title = 'Sort';
    body = (
      <>
        <button className={tool === 'window' ? 'active' : ''} onClick={() => s().setTool('window')}>
          Fönster i vägg
        </button>
        <button className={tool === 'takfonster' ? 'active' : ''} onClick={() => s().setTool('takfonster')} title="Fönster i taket, ovanför våningen du ritar på">
          Takfönster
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
    <div className="tool-options" ref={barRef}>
      {pos?.arrow != null && <span className="tool-options-arrow" style={{ left: pos.arrow }} />}
      <div className="tool-options-inner" ref={innerRef} style={{ marginLeft: pos ? pos.pad - 10 : 0 }}>
        <span className="tool-options-title">{title}</span>
        {body}
      </div>
    </div>
  );
}
