import { useMemo, useRef, useState } from 'react';
import { ExportDialog } from './ExportDialog';
import { OpenDialog } from './OpenDialog';
import { ResultDialog } from './ResultDialog';
import { readHouseFile, saveHouseToFile } from '../io/file';
import { formatTime, isDirty, saveHouse, unlinkHouse, useRemote } from '../io/server';
import { WALL_PRESETS } from '../model/defaults';
import { FOUNDATION_KINDS } from '../model/foundations';
import type { WallKind } from '../model/types';
import { activeFloor, useStore, type Tool, type ViewMode } from '../store';
import { isBasement } from '../model/levels';

const TOOLS: { id: Tool; label: string; key: string; icon: string }[] = [
  { id: 'select', label: 'Markera', key: 'V', icon: '↖' },
  { id: 'rect', label: 'Rum', key: 'R', icon: '▭' },
  { id: 'wall', label: 'Vägg', key: 'W', icon: '╱' },
  { id: 'door', label: 'Dörr', key: 'D', icon: '◜' },
  { id: 'window', label: 'Fönster', key: 'F', icon: '▤' },
  { id: 'stair', label: 'Trappa', key: 'T', icon: '☰' },
  { id: 'grund', label: 'Grund', key: 'G', icon: '▦' },
  { id: 'furniture', label: 'Möbler', key: 'M', icon: '⊡' },
  { id: 'el', label: 'El', key: 'L', icon: 'ϟ' },
];

const VIEW_MODES: { id: ViewMode; label: string }[] = [
  { id: '2d', label: '2D' },
  { id: 'split', label: '2D + 3D' },
  { id: '3d', label: '3D' },
];

export function Toolbar() {
  const tool = useStore((s) => s.tool);
  const wallKind = useStore((s) => s.wallKind);
  const wallConcrete = useStore((s) => s.wallConcrete);
  const basement = useStore((s) => isBasement(s.house, activeFloor(s)));
  const doorKind = useStore((s) => s.doorKind);
  const foundationKind = useStore((s) => s.foundationKind);
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const viewMode = useStore((s) => s.viewMode);
  const s = useStore.getState;
  const fileRef = useRef<HTMLInputElement>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [resultOpen, setResultOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const server = useRemote((r) => r.available);
  const link = useRemote((r) => r.link);
  const busy = useRemote((r) => r.busy);
  const others = useRemote((r) => r.others);
  const othersDirty = useRemote((r) => r.othersDirty);
  const house = useStore((x) => x.house);
  const dirty = useMemo(() => isDirty(house, link), [house, link]);

  return (
    <header className="toolbar">
      <div className="brand">Husbyggare</div>

      <div className="group seg">
        {VIEW_MODES.map((m) => (
          <button
            key={m.id}
            className={viewMode === m.id ? 'active' : ''}
            onClick={() => {
              s().setViewMode(m.id);
              // Låt 2D-vyn hinna ändra storlek innan den centreras
              setTimeout(() => s().fitView(), 50);
            }}
          >
            {m.label}
          </button>
        ))}
      </div>

      <div className="group">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            className={tool === t.id ? 'active' : ''}
            onClick={() => s().setTool(t.id)}
            title={`${t.label} (${t.key})`}
          >
            <span className="icon">{t.icon}</span>
            {t.label}
          </button>
        ))}
      </div>

      {tool === 'door' && (
        <div className="group">
          <button className={doorKind === 'dorr' ? 'active' : ''} onClick={() => s().setDoorKind('dorr')}>
            Slagdörr
          </button>
          <button className={doorKind === 'garageport' ? 'active' : ''} onClick={() => s().setDoorKind('garageport')}>
            Garageport
          </button>
          <button className={doorKind === 'oppning' ? 'active' : ''} onClick={() => s().setDoorKind('oppning')} title="Ett hål i väggen utan dörr">
            Öppning
          </button>
          <button className={doorKind === 'skjutdorr' ? 'active' : ''} onClick={() => s().setDoorKind('skjutdorr')}>
            Skjutdörr
          </button>
        </div>
      )}

      {tool === 'grund' && (
        <div className="group">
          {FOUNDATION_KINDS.map((k) => (
            <button key={k.id} className={foundationKind === k.id ? 'active' : ''} onClick={() => s().setFoundationKind(k.id)} title={k.hint}>
              {k.label}
            </button>
          ))}
        </div>
      )}

      {(tool === 'wall' || tool === 'rect') && (
        <div className="group">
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
        </div>
      )}

      <div className="group">
        <button disabled={!canUndo} onClick={() => s().undo()} title="Ångra (Ctrl+Z)">
          ↶ Ångra
        </button>
        <button disabled={!canRedo} onClick={() => s().redo()} title="Gör om (Ctrl+Y)">
          ↷ Gör om
        </button>
        <button onClick={() => s().fitView()} title="Visa hela huset">
          ⤢ Visa allt
        </button>
      </div>

      <div className="spacer" />

      <div className="group">
        <button
          onClick={() => {
            if (confirm('Börja om med ett tomt hus? (Du kan ångra med Ctrl+Z)')) {
              s().newHouse();
              unlinkHouse();
            }
          }}
        >
          Nytt
        </button>
        {server ? (
          <>
            <button onClick={() => setArchiveOpen(true)} title="Hus som sparats på servern">
              Öppna…
            </button>
            <button
              disabled={busy}
              className={dirty ? 'unsaved' : ''}
              onClick={() => void saveHouse()}
              title={link ? `Sparat på servern ${formatTime(link.savedAt)} (Ctrl+S)` : 'Spara på servern (Ctrl+S)'}
            >
              {busy ? 'Sparar…' : dirty ? '● Spara' : link ? '✓ Sparat' : 'Spara'}
            </button>
          </>
        ) : (
          <>
            <button onClick={() => fileRef.current?.click()}>Öppna…</button>
            <button onClick={() => saveHouseToFile(s().house)}>Spara fil</button>
          </>
        )}
        {server && link && others > 0 && (
          <span
            className="presence-warn"
            title={
              'Samma hus är öppet på en annan dator eller i en annan flik just nu. Ändrar ni båda samtidigt får den som sparar sist ' +
              'välja mellan att skriva över eller spara en kopia. Prata ihop er, eller låt en i taget rita.'
            }
          >
            ⚠ Öppet på {others === 1 ? 'en annan dator' : `${others} andra datorer`}
            {othersDirty > 0 ? ' – med osparade ändringar' : ''}
          </span>
        )}
        {archiveOpen && <OpenDialog onClose={() => setArchiveOpen(false)} />}
        <button onClick={() => setResultOpen(true)} title="Materiallista, kostnadskalkyl, tidslinje, varningar och checklista för bygglov">
          Resultat…
        </button>
        {resultOpen && <ResultDialog onClose={() => setResultOpen(false)} />}
        <button className="primary" onClick={() => setExportOpen(true)}>
          Ritningar…
        </button>
        {exportOpen && <ExportDialog onClose={() => setExportOpen(false)} />}
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            try {
              s().load(await readHouseFile(f));
              setTimeout(() => s().fitView(), 0);
            } catch (err) {
              alert((err as Error).message);
            }
          }}
        />
      </div>
    </header>
  );
}
