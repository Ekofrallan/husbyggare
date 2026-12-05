import { useMemo, useState } from 'react';
import { uploadImage } from '../io/server';
import { allMaterials, CATEGORY_LABEL, imageToMaterial, materialUrl, type MaterialDef } from '../model/materials';
import { newId } from '../model/ops';
import type { MatCategory } from '../model/types';
import { useStore } from '../store';

/** Rutnät med materialrutor att välja bland, plus "＋ Från bild" */
export function MaterialPicker({
  label,
  category,
  value,
  onChange,
  allowNone,
}: {
  label: string;
  category: MatCategory;
  value: string | null | undefined;
  onChange: (id: string | null) => void;
  /** Tillåt "ingen" (t.ex. golv i rumstypens färg) */
  allowNone?: string;
}) {
  const house = useStore((s) => s.house);
  const [importing, setImporting] = useState(false);
  const mats = useMemo(() => allMaterials(house).filter((m) => m.category === category), [house, category]);
  const current = mats.find((m) => m.id === value);
  return (
    <div className="matpicker">
      <div className="matpicker-head">
        <span>{label}</span>
        <em>{current?.name ?? allowNone ?? ''}</em>
      </div>
      <div className="swatches">
        {allowNone && (
          <button className={`swatch none${!value ? ' active' : ''}`} title={allowNone} onClick={() => onChange(null)}>
            ∅
          </button>
        )}
        {mats.map((m) => (
          <Swatch key={m.id} m={m} active={m.id === value} onClick={() => onChange(m.id)} />
        ))}
        <button className="swatch add" title="Lägg till eget material från en bild" onClick={() => setImporting(true)}>
          ＋
        </button>
      </div>
      {importing && (
        <MaterialImportDialog
          category={category}
          onClose={() => setImporting(false)}
          onCreated={(id) => {
            setImporting(false);
            onChange(id);
          }}
        />
      )}
    </div>
  );
}

function Swatch({ m, active, onClick }: { m: MaterialDef; active: boolean; onClick: () => void }) {
  const url = useMemo(() => materialUrl(m), [m]);
  return (
    <button
      className={`swatch${active ? ' active' : ''}`}
      title={m.name + (m.builtin ? '' : ' (eget)')}
      onClick={onClick}
      style={{ backgroundImage: `url(${url})`, backgroundSize: m.category === 'vagg' && !m.url ? '100%' : '200%' }}
    />
  );
}

/** Dialog: välj en bild, ge den namn och storlek, gör den sömlös */
export function MaterialImportDialog({
  category,
  onClose,
  onCreated,
}: {
  category: MatCategory;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState('');
  const [cat, setCat] = useState<MatCategory>(category);
  const [tileCm, setTileCm] = useState(60);
  const [seamless, setSeamless] = useState(true);
  const [preview, setPreview] = useState<{ dataUrl: string; color: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async (f: File, seam: boolean) => {
    setBusy(true);
    try {
      setPreview(await imageToMaterial(f, { seamless: seam }));
    } catch {
      alert('Kunde inte läsa bilden. Prova en JPG- eller PNG-fil.');
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!preview) return;
    const id = newId('mat');
    // Bilden sparas på servern om den finns (annars i huset, vilket tar plats i webbläsaren)
    setBusy(true);
    const url = (await uploadImage(preview.dataUrl)) ?? preview.dataUrl;
    setBusy(false);
    useStore.getState().applyHouse((h) => ({
      ...h,
      materials: [
        ...(h.materials ?? []),
        { id, name: name.trim() || 'Eget material', category: cat, tile: Math.max(50, tileCm * 10), dataUrl: url, color: preview.color },
      ],
    }));
    onCreated(id);
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal import">
        <header>
          <h2>Eget material från bild</h2>
          <button onClick={onClose}>Avbryt</button>
        </header>
        <p className="note">
          Ta ett foto rakt framifrån på en tapet, ett golv, kakel eller en fasad – eller använd en bild från en butiks
          webbplats. Bilden beskärs till en kvadrat. "Sömlös" tonar ihop kanterna så att mönstret inte får skarvar när
          det upprepas.
        </p>
        <div className="import-grid">
          <div>
            <label className="field">
              <span>Bild</span>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  setFile(f);
                  if (!name) setName(f.name.replace(/\.[^.]+$/, ''));
                  load(f, seamless);
                }}
              />
            </label>
            <label className="field">
              <span>Namn</span>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="t.ex. Tapet från Boråstapeter" />
            </label>
            <label className="field">
              <span>Används till</span>
              <select value={cat} onChange={(e) => setCat(e.target.value as MatCategory)}>
                {(Object.keys(CATEGORY_LABEL) as MatCategory[]).map((c) => (
                  <option key={c} value={c}>
                    {CATEGORY_LABEL[c]}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Bilden motsvarar (bredd i verkligheten)</span>
              <span className="input-unit">
                <input type="number" min={5} value={tileCm} onChange={(e) => setTileCm(Number(e.target.value) || 60)} />
                <em>cm</em>
              </span>
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={seamless}
                onChange={(e) => {
                  setSeamless(e.target.checked);
                  if (file) load(file, e.target.checked);
                }}
              />
              Gör sömlös
            </label>
          </div>
          <div className="import-preview">
            {busy && <span className="note">Bearbetar …</span>}
            {preview && !busy && (
              <>
                <span className="note">Så här ser det ut upprepat (2 × 2):</span>
                <div className="tiled" style={{ backgroundImage: `url(${preview.dataUrl})` }} />
              </>
            )}
            {!preview && !busy && <span className="note">Välj en bild för att se en förhandsvisning.</span>}
          </div>
        </div>
        <div className="row end">
          <button className="primary" disabled={!preview || busy} onClick={save}>
            Spara material
          </button>
        </div>
      </div>
    </div>
  );
}
