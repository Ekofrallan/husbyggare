import { useMemo, useState } from 'react';
import { downloadDxf } from '../drawing/dxf';
import { exportPdf } from '../drawing/pdf';
import { buildSheets, type Paper } from '../drawing/sheet';
import { sheetToSvg } from '../drawing/svg';
import { houseBox, sectionLines } from '../drawing/section';
import { useStore } from '../store';

const today = () => new Date().toISOString().slice(0, 10);

/** Reglage för var sektionerna A–A och B–B går genom huset */
function SectionPlacement() {
  const house = useStore((s) => s.house);
  const box = houseBox(house);
  const lines = sectionLines(house);
  if (!box || lines.length < 2) return null;
  const set = (key: 'a' | 'b', v: number | undefined) =>
    useStore.getState().applyHouse((h) => {
      const sections = { ...h.sections, [key]: v };
      if (v === undefined) delete sections[key];
      return { ...h, sections: Object.keys(sections).length ? sections : undefined };
    });
  const m = (v: number) => (v / 1000).toFixed(1).replace('.', ',');
  const row = (key: 'a' | 'b', label: string, lo: number, hi: number, value: number, from: string) => (
    <label className="field section-place">
      <span>
        {label}: {m(value - lo)} m från {from}
        {house.sections?.[key] === undefined ? ' (automatiskt)' : ''}
      </span>
      <span className="row" style={{ alignItems: 'center', gap: 6 }}>
        <input type="range" min={lo + 100} max={hi - 100} step={50} value={value} onChange={(e) => set(key, Number(e.target.value))} style={{ flex: 1 }} />
        {house.sections?.[key] !== undefined && <button onClick={() => set(key, undefined)}>Auto</button>}
      </span>
    </label>
  );
  return (
    <div className="export-options">
      {row('a', 'Sektion A–A (snitt vänster–höger)', box.minY, box.maxY, lines[0].at.y, 'husets överkant i planen')}
      {row('b', 'Sektion B–B (snitt upp–ner)', box.minX, box.maxX, lines[1].at.x, 'husets vänstra kant i planen')}
    </div>
  );
}

export function ExportDialog({ onClose }: { onClose: () => void }) {
  const house = useStore((s) => s.house);
  const [paper, setPaper] = useState<Paper>('A3');
  const [scale, setScale] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState(0);
  const [furniture, setFurniture] = useState(true);
  const [openings, setOpenings] = useState(true);
  const [areas, setAreas] = useState(true);
  const [roomDesc, setRoomDesc] = useState(true);

  const sheets = useMemo(() => buildSheets(house, { paper, scale, date: today(), furniture, openings, areas, roomDesc }), [house, paper, scale, furniture, openings, areas, roomDesc]);
  // Antalet blad kan minska när ett val ändras
  const cur = Math.min(page, sheets.length - 1);
  const svgs = useMemo(() => sheets.map(sheetToSvg), [sheets]);
  const fileName = `${house.name.replace(/[\\/:*?"<>|]/g, '') || 'hus'} – ritningar`;
  const empty = house.floors[0].walls.length === 0;

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal export">
        <header>
          <h2>Ritningar till arkitekten</h2>
          <button onClick={onClose}>Stäng</button>
        </header>

        <div className="export-options">
          <label className="field">
            <span>Papper</span>
            <select value={paper} onChange={(e) => setPaper(e.target.value as Paper)}>
              <option value="A3">A3 liggande</option>
              <option value="A4">A4 liggande</option>
            </select>
          </label>
          <label className="field">
            <span>Skala</span>
            <select value={scale ?? ''} onChange={(e) => setScale(e.target.value ? Number(e.target.value) : null)}>
              <option value="">Automatisk</option>
              <option value="50">1:50</option>
              <option value="100">1:100</option>
              <option value="200">1:200</option>
            </select>
          </label>
          <label className="check" style={{ marginBottom: 8 }}>
            <input type="checkbox" checked={furniture} onChange={(e) => setFurniture(e.target.checked)} />
            Visa möbler
          </label>
          <label className="check" style={{ marginBottom: 8 }} title="Ett blad med alla fönster, dörrar och portar, och beteckningarna (F1, D1 …) på planritningarna">
            <input type="checkbox" checked={openings} onChange={(e) => setOpenings(e.target.checked)} />
            Fönster- och dörrförteckning
          </label>
          <label className="check" style={{ marginBottom: 8 }} title="Ett blad med boarea, biarea, bruttoarea, öppenarea och byggnadsarea per våning och för hela huset">
            <input type="checkbox" checked={areas} onChange={(e) => setAreas(e.target.checked)} />
            Areor
          </label>
          <label className="check" style={{ marginBottom: 8 }} title="En tabell med golv, väggar, tak, el, värme och inredning för varje rum, och rumsnummer på planritningarna">
            <input type="checkbox" checked={roomDesc} onChange={(e) => setRoomDesc(e.target.checked)} />
            Rumsbeskrivning
          </label>
          <div className="seg page-tabs">
            {sheets.map((s, i) => (
              <button key={i} className={cur === i ? 'active' : ''} onClick={() => setPage(i)}>
                {i + 1}. {s.title}
              </button>
            ))}
          </div>
          <div className="spacer" />
          <button
            className="primary"
            disabled={busy || empty}
            onClick={async () => {
              setBusy(true);
              try {
                await exportPdf(sheets, fileName);
              } catch (e) {
                alert(`Kunde inte skapa PDF: ${(e as Error).message}`);
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? 'Skapar PDF …' : 'Ladda ner PDF'}
          </button>
          <button disabled={empty} onClick={() => downloadDxf(house, fileName, furniture, openings)} title="Planritningen i skala 1:1 för CAD-program">
            Ladda ner DXF
          </button>
        </div>

        {sheets[cur]?.title !== 'Fasader' && sheets[cur]?.title !== 'Situationsplan' && !!sheets[cur]?.views.length && <SectionPlacement />}

        <div className="sheet-preview" dangerouslySetInnerHTML={{ __html: svgs[cur] }} />

        <p className="note">
          PDF:en innehåller situationsplan (när tomtgränsen är ritad), planritningar, fasader och sektioner i skala, areorna, rumsbeskrivningen och fönster- och dörrförteckningen – skriv ut i 100 % (ingen anpassning) för att kunna mäta på
          papperet. DXF-filen innehåller planritningen i skala 1:1 (millimeter) och kan öppnas i arkitektens CAD-program.
          {house.north === undefined && ' Planens uppåt antas vara norr – ställ in var norr är under Hus.'}
        </p>
      </div>
    </div>
  );
}
