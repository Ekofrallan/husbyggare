import { useMemo, useRef, useState } from 'react';
import { ExportDialog } from './ExportDialog';
import { NewHouseDialog } from './NewHouseDialog';
import { OpenDialog } from './OpenDialog';
import { ResultDialog } from './ResultDialog';
import { ShareDialog } from './ShareDialog';
import { readHouseFile, saveHouseToFile } from '../io/file';
import { formatTime, isDirty, saveHouse, useRemote } from '../io/server';
import { useStore, type Tool, type ViewMode } from '../store';
import { Icon } from './icons';
import { openNotes } from '../model/notes';

/** Verktygen i grupper: rita huset, öppningar i väggarna, inredning */
const TOOL_GROUPS: { title: string; tools: { id: Tool; label: string; key: string; tip: string }[] }[] = [
  {
    title: 'Rita',
    tools: [
      { id: 'select', label: 'Markera', key: 'V', tip: 'Markera, flytta och ändra' },
      { id: 'rect', label: 'Rum', key: 'R', tip: 'Rita ett rektangulärt rum (fyra väggar)' },
      { id: 'wall', label: 'Vägg', key: 'W', tip: 'Rita vägg för vägg' },
      { id: 'zon', label: 'Zon', key: 'Z', tip: 'Dela ett stort rum i zoner med en osynlig gräns, t.ex. kök och vardagsrum' },
      { id: 'grund', label: 'Grund', key: 'G', tip: 'Lägg ut en egen grund (carport, förråd, altan)' },
      { id: 'matt', label: 'Mät', key: 'A', tip: 'Måttband: klicka på två punkter för att mäta avståndet. Fäster mot väggarnas ytor, hörn och möblernas kanter. Shift = vågrätt eller lodrätt. Måtten ligger kvar tills du tar bort dem.' },
      { id: 'lapp', label: 'Lapp', key: 'N', tip: 'Anteckningar: klicka där lappen ska sitta och skriv, t.ex. "fråga om bärande vägg här". Andra kan svara och bocka av. Lapparna sparas med huset.' },
      { id: 'text', label: 'Text', key: 'X', tip: 'Text och pilar på ritningen: klicka där texten ska stå. Dra från det pilen ska peka på till där texten ska stå för att få en pil. Texterna kommer med på utskrivna ritningar.' },
      { id: 'uppfart', label: 'Tomt', key: 'U', tip: 'Rita på tomten: uppfart och gångar i grus eller asfalt, gräsmatta och rabatter. Träd och buskar finns under Möbler → Trädgård.' },
    ],
  },
  {
    title: 'Öppningar',
    tools: [
      { id: 'door', label: 'Dörr', key: 'D', tip: 'Dörr, skjutdörr, garageport eller öppning' },
      { id: 'window', label: 'Fönster', key: 'F', tip: 'Fönster' },
      { id: 'balkong', label: 'Balkong', key: 'B', tip: 'Balkong på övervåningen, med räcke och stolpar' },
    ],
  },
  {
    title: 'Inredning',
    tools: [
      { id: 'stair', label: 'Trappa', key: 'T', tip: 'Trappa upp till våningen ovanför' },
      { id: 'furniture', label: 'Möbler', key: 'M', tip: 'Möbler och inredning' },
      { id: 'el', label: 'El', key: 'L', tip: 'Uttag, strömbrytare och lampor' },
    ],
  },
];

const VIEW_MODES: { id: ViewMode; label: string }[] = [
  { id: '2d', label: '2D' },
  { id: 'split', label: '2D + 3D' },
  { id: '3d', label: '3D' },
];

export function Toolbar() {
  const tool = useStore((s) => s.tool);
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const viewMode = useStore((s) => s.viewMode);
  const s = useStore.getState;
  const fileRef = useRef<HTMLInputElement>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [resultOpen, setResultOpen] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const server = useRemote((r) => r.available);
  const link = useRemote((r) => r.link);
  const busy = useRemote((r) => r.busy);
  const others = useRemote((r) => r.others);
  const othersDirty = useRemote((r) => r.othersDirty);
  const house = useStore((x) => x.house);
  const dirty = useMemo(() => isDirty(house, link), [house, link]);
  const notesOpen = useMemo(() => openNotes(house), [house]);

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

      {TOOL_GROUPS.map((g) => (
        <div key={g.title} className="group tools" role="group" aria-label={g.title}>
          <span className="group-title">{g.title}</span>
          <div className="tool-row">
            {g.tools.map((t) => (
              <button
                key={t.id}
                className={`tool${tool === t.id || (t.id === 'uppfart' && tool === 'tomt') || (t.id === 'window' && tool === 'takfonster') ? ' active' : ''}`}
                onClick={() => s().setTool(t.id)}
                title={`${t.tip} (${t.key})`}
              >
                <Icon name={t.id} />
                <span>{t.label}</span>
                {t.id === 'lapp' && notesOpen > 0 && (
                  <b className="tool-badge" title={`${notesOpen} lappar som inte är avbockade`}>
                    {notesOpen}
                  </b>
                )}
              </button>
            ))}
          </div>
        </div>
      ))}

      <div className="group icons">
        <button disabled={!canUndo} onClick={() => s().undo()} title="Ångra (Ctrl+Z)" aria-label="Ångra">
          <Icon name="undo" />
        </button>
        <button disabled={!canRedo} onClick={() => s().redo()} title="Gör om (Ctrl+Y)" aria-label="Gör om">
          <Icon name="redo" />
        </button>
        <button onClick={() => s().fitView()} title="Visa hela huset" aria-label="Visa allt">
          <Icon name="fit" />
        </button>
      </div>

      <div className="spacer" />

      <div className="group">
        <button onClick={() => setNewOpen(true)} title="Börja på ett nytt hus: tomt papper eller en mall (1-plan, 1½-plan, 2-plan)">
          Nytt…
        </button>
        {newOpen && <NewHouseDialog onClose={() => setNewOpen(false)} />}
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
        {server && (
          <button onClick={() => setShareOpen(true)} title="Läslänk: låt andra gå runt i huset i mobilen utan att kunna ändra något">
            Dela…
          </button>
        )}
        {shareOpen && <ShareDialog onClose={() => setShareOpen(false)} />}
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
