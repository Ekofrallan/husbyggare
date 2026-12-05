import { useMemo, useState } from 'react';
import { downloadDxf } from '../drawing/dxf';
import { exportPdf } from '../drawing/pdf';
import { buildSheets, type Paper } from '../drawing/sheet';
import { sheetToSvg } from '../drawing/svg';
import { useStore } from '../store';

const today = () => new Date().toISOString().slice(0, 10);

export function ExportDialog({ onClose }: { onClose: () => void }) {
  const house = useStore((s) => s.house);
  const [paper, setPaper] = useState<Paper>('A3');
  const [scale, setScale] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState(0);
  const [furniture, setFurniture] = useState(true);

  const sheets = useMemo(() => buildSheets(house, { paper, scale, date: today(), furniture }), [house, paper, scale, furniture]);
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
          <div className="seg page-tabs">
            {sheets.map((s, i) => (
              <button key={i} className={page === i ? 'active' : ''} onClick={() => setPage(i)}>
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
          <button disabled={empty} onClick={() => downloadDxf(house, fileName, furniture)} title="Planritningen i skala 1:1 för CAD-program">
            Ladda ner DXF
          </button>
        </div>

        <div className="sheet-preview" dangerouslySetInnerHTML={{ __html: svgs[Math.min(page, svgs.length - 1)] }} />

        <p className="note">
          PDF:en innehåller planritningar, fasader och sektioner i skala – skriv ut i 100 % (ingen anpassning) för att kunna mäta på
          papperet. DXF-filen innehåller planritningen i skala 1:1 (millimeter) och kan öppnas i arkitektens CAD-program.
          Planens uppåt antas vara norr.
        </p>
      </div>
    </div>
  );
}
