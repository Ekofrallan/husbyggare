import { useMemo } from 'react';
import { crookedWalls, straightenWalls } from '../model/ops';
import { isBeamTruss, junctionMode, ROOF_TYPES, roofModel, roofSettings, sadelProfile, shiftBlockedByTruss, TRUSS_TYPES, type Wing } from '../model/roof';
import type { RoofSettings, RoofType, TrussType } from '../model/types';
import { useStore } from '../store';
import { NumberField } from './fields';

/** Taktyp, takstolstyp, lutning och utsprång */
export function RoofSection() {
  const house = useStore((s) => s.house);
  const { applyHouse } = useStore.getState();
  const r = roofSettings(house);
  const set = (patch: Partial<RoofSettings>) => applyHouse((h) => ({ ...h, roof: { ...roofSettings(h), ...patch } }));
  const trussAllowed = r.type === 'sadel' || r.type === 'valm';
  const truss = TRUSS_TYPES.find((t) => t.id === r.truss)!;
  return (
    <>
      <div className="field">
        <span>Taktyp</span>
        <div className="roof-types">
          {ROOF_TYPES.map((t) => (
            <button
              key={t.id}
              className={r.type === t.id ? 'active' : ''}
              onClick={() => set({ type: t.id as RoofType, pitch: r.type === t.id ? r.pitch : t.pitch })}
              title={t.label}
            >
              <RoofIcon type={t.id} />
              <span>{t.label}</span>
            </button>
          ))}
        </div>
      </div>
      {trussAllowed && (
        <label className="field">
          <span>Takstolar</span>
          <select
            value={r.truss}
            onChange={(e) => {
              e.target.blur();
              const truss = e.target.value as TrussType;
              // Inredningsbar vind behöver brant tak
              set({ truss, pitch: truss === 'vind' && r.pitch < 38 ? 38 : r.pitch });
            }}
          >
            {TRUSS_TYPES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {trussAllowed && <p className="note">{truss.hint}</p>}
      {trussAllowed && isBeamTruss(r.truss) && (
        <label className="field">
          <span>Innertak</span>
          <select
            value={r.exposed ?? true ? 'synliga' : 'dolda'}
            onChange={(e) => {
              e.target.blur();
              set({ exposed: e.target.value === 'synliga' });
            }}
          >
            <option value="synliga">Synliga takbjälkar och nockbalk</option>
            <option value="dolda">Slätt vitt innertak (bara nockbalken syns)</option>
          </select>
        </label>
      )}
      {r.type !== 'platt' && (
        <p className="note">
          {r.type === 'pulpet' || !trussAllowed || r.truss === 'fackverk' || r.truss === 'vind'
            ? 'Rummen under taket får ett platt vitt innertak i väggarnas överkant.'
            : r.truss === 'sax'
              ? 'Rummen under taket får ett lutande vitt innertak (halva taklutningen). Väggarna byggs upp till innertaket.'
              : 'Innertaket följer taket ända upp till nocken. Gavlar och innerväggar byggs upp till innertaket.'}
        </p>
      )}
      {trussAllowed && r.truss !== 'fackverk' && (
        <label className="field">
          <span>Där flyglar möts (L/U/O-hus)</span>
          <select
            value={junctionMode(r)}
            onChange={(e) => {
              e.target.blur();
              set({ junction: e.target.value as 'genomgaende' | 'oppen' });
            }}
          >
            <option value="genomgaende">Genomgående takstolar (enklast)</option>
            <option value="oppen">{r.truss === 'sax' ? 'Öppen vinkel – klippta takstolar' : isBeamTruss(r.truss) ? 'Öppen vinkel – nockbalkarna möts' : 'Öppen vinkel – avväxling'}</option>
          </select>
        </label>
      )}
      {trussAllowed && r.truss !== 'fackverk' && (
        <p className="note">
          {junctionMode(r) === 'oppen'
            ? r.truss === 'sax'
              ? 'Takstolarna i båda flyglarna klipps längs ränndalen, så att det höga lutande innertaket fortsätter in där flyglarna möts.'
              : isBeamTruss(r.truss)
                ? 'Flygelns nockbalk går in till huvudtaket och takbjälkarna kapas mot ränndalssparrar – det öppna taket fortsätter in i flygeln.'
                : 'Huvudtakets takstolar kapas där flygeln ansluter och bärs av dubbla takstolar, nockbalk och ränndalssparrar – utrymmet under taket hänger ihop.'
            : 'Huvudtakets takstolar går igenom hela vägen och flygelns tak läggs på med pålagda takstolar. Flygelns innertak slutar mot en vägg vid huvudflygeln.'}
        </p>
      )}
      <div className="row two">
        <NumberField label="Lutning" value={r.pitch} unit="°" min={1} onCommit={(v) => set({ pitch: Math.min(60, Math.max(1, v)) })} />
        <NumberField label="Takfotsutsprång" value={r.overhang} unit="mm" onCommit={(v) => set({ overhang: Math.min(1500, v) })} />
      </div>
      {r.type === 'pulpet' && (
        <button onClick={() => set({ flip: !r.flip })} style={{ marginBottom: 10 }}>
          ⇄ Byt hög sida
        </button>
      )}
      {r.type !== 'platt' && <RidgeDirections />}
      {r.type !== 'platt' && house.floors.length > 1 && (
        <>
          <label className="check">
            <input type="checkbox" checked={!!r.extendUpper} onChange={(e) => set({ extendUpper: e.target.checked })} />
            Ett långt tak: övervåningens tak fortsätter över lägre delar i samma linje
          </label>
          <p className="note">
            En del med en våning som ligger i förlängningen av övervåningen (längs nocken) får samma tak i stället för ett eget lägre
            tak. Väggarna där byggs upp till takfoten – under kan det bli högt i tak, ett förråd eller en carport.
          </p>
        </>
      )}
      <RoofCheck />
      <p className="note">
        Hus med L-, U- eller O-form får tak per flygel som möts i kilrännor. För en innergård: markera rummet i mitten
        som typen "Innergård / ute".
      </p>
    </>
  );
}

/** Nockriktning per flygel: automatiskt längs flygelns långsida, eller vald */
function RidgeDirections() {
  const house = useStore((s) => s.house);
  const model = useMemo(() => roofModel(house), [house]);
  if (!model) return null;
  const wings = model.wings.filter((w) => !w.lean);
  if (!wings.length) return null;
  const r = roofSettings(house);
  const setDir = (key: { x: number; y: number }, alongX: boolean | null) =>
    useStore.getState().applyHouse((h) => {
      const s = roofSettings(h);
      const near = (p: { x: number; y: number }) => Math.hypot(p.x - key.x, p.y - key.y) < 600;
      const ridges = (s.ridges ?? []).filter((x) => !near(x.at));
      if (alongX !== null) ridges.push({ at: { x: Math.round(key.x), y: Math.round(key.y) }, alongX });
      return { ...h, roof: { ...s, ridges } };
    });
  const m = (v: number) => (v / 1000).toFixed(1).replace('.', ',');
  return (
    <div className="field">
      <span>{r.type === 'pulpet' ? 'Takfallets riktning' : 'Nockens riktning'}</span>
      {wings.map((w, i) => {
        const dx = w.rect.maxX - w.rect.minX;
        const dy = w.rect.maxY - w.rect.minY;
        return (
          <div key={i} className="row wrap" style={{ alignItems: 'center', gap: 6, marginBottom: 4 }}>
            <small style={{ flex: '1 1 100%' }}>
              {wings.length > 1 ? `Flygel ${i + 1} – ` : ''}
              {m(dx)} × {m(dy)} m{model.wings.some((x) => x.floorName !== w.floorName) ? `, ${w.floorName.toLowerCase()}` : ''}
              {w.ridgeSet ? '' : ' (automatisk)'}
            </small>
            <button className={w.alongX ? 'active' : ''} onClick={() => setDir(w.key, true)} title="Nocken går vänster–höger i ritningen">
              ↔ Vänster–höger
            </button>
            <button className={!w.alongX ? 'active' : ''} onClick={() => setDir(w.key, false)} title="Nocken går upp–ner i ritningen">
              ↕ Upp–ner
            </button>
            {w.ridgeSet && (
              <button onClick={() => setDir(w.key, null)} title="Låt appen välja (längs flygelns långsida)">
                Auto
              </button>
            )}
            {r.type === 'sadel' && <RidgeShift w={w} wings={model.wings} />}
          </div>
        );
      })}
      <p className="note">
        Automatiskt går nocken längs flygelns långsida. Vänder du den blir gavlarna på långsidorna och nocken högre.
        {r.type === 'sadel' && ' Med reglaget flyttar du nocken i sidled: det ena takfallet blir längre (med den valda lutningen) och det andra kortare och brantare.'}
      </p>
    </div>
  );
}

/** Flytta nocken i sidled (osymmetriskt sadeltak) för en flygel */
function RidgeShift({ w, wings }: { w: Wing; wings: Wing[] }) {
  const house = useStore((s) => s.house);
  const r = roofSettings(house);
  const half = (w.alongX ? w.rect.maxY - w.rect.minY : w.rect.maxX - w.rect.minX) / 2;
  const max = Math.max(0, Math.floor((half - 400) / 100) * 100);
  const wanted = w.shiftWanted ?? 0;
  const setShift = (mm: number) =>
    useStore.getState().applyHouse((h) => {
      const s = roofSettings(h);
      const near = (p: { x: number; y: number }) => Math.hypot(p.x - w.key.x, p.y - w.key.y) < 600;
      const ridgeShift = (s.ridgeShift ?? []).filter((x) => !near(x.at));
      if (mm) ridgeShift.push({ at: { x: Math.round(w.key.x), y: Math.round(w.key.y) }, mm });
      return { ...h, roof: { ...s, ridgeShift } };
    });
  const blockedTruss = shiftBlockedByTruss(r.truss);
  const joined = w.cut[0] || w.cut[1] || wings.some((x) => x.joinedTo.includes(w));
  const blocked = blockedTruss ?? (joined ? 'Flygeln möter en annan flygel i en kilränna – där måste nocken ligga mitt i.' : w.slide ? 'Taket fortsätter ner över en lägre del (släptak) – där måste nocken ligga mitt i.' : null);
  if (max <= 0) return null;
  const [neg, pos] = w.alongX ? ['uppåt', 'nedåt'] : ['åt vänster', 'åt höger'];
  const m = (v: number) => (Math.abs(v) / 1000).toFixed(1).replace('.', ',');
  const prof = sadelProfile(w, w.eave, r.pitch);
  const steep = Math.round((Math.atan(Math.max(prof.tMinus, prof.tPlus)) * 180) / Math.PI);
  return (
    <div style={{ flex: '1 1 100%', marginTop: 4 }}>
      <small>
        Nockens läge: {wanted === 0 ? 'mitt i' : `${m(wanted)} m ${wanted < 0 ? neg : pos} från mitten`}
        {w.shift ? ` – kortare sidan ${steep}°` : ''}
      </small>
      <div className="row" style={{ alignItems: 'center', gap: 6 }}>
        <input
          type="range"
          min={-max}
          max={max}
          step={100}
          value={Math.max(-max, Math.min(max, wanted))}
          onChange={(e) => setShift(Number(e.target.value))}
          style={{ flex: 1 }}
          title={`Dra för att flytta nocken ${neg} eller ${pos}`}
        />
        {wanted !== 0 && <button onClick={() => setShift(0)}>Mitt i</button>}
      </div>
      {wanted !== 0 && blocked && <p className="note" style={{ color: "#b45309" }}>{blocked}</p>}
    </div>
  );
}

function RoofIcon({ type }: { type: RoofType }) {
  const paths: Record<RoofType, string> = {
    sadel: 'M3 18 L16 6 L29 18 M7 18 V26 H25 V18',
    valm: 'M3 18 L11 8 H21 L29 18 M7 18 V26 H25 V18',
    pulpet: 'M3 18 L29 8 M7 17 V26 H25 V10',
    platt: 'M3 12 H29 M7 12 V26 H25 V12',
  };
  return (
    <svg viewBox="0 0 32 30" width={30} height={26}>
      <path d={paths[type]} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinejoin="round" />
    </svg>
  );
}

/** Visar hur taket har tolkats och erbjuder att räta upp nästan raka väggar */
function RoofCheck() {
  const house = useStore((s) => s.house);
  const model = useMemo(() => roofModel(house), [house]);
  const crooked = useMemo(() => house.floors.reduce((n, f) => n + crookedWalls(f).length, 0), [house]);
  if (!model) return null;
  const perFloor = new Map<string, number>();
  for (const w of model.wings) perFloor.set(w.floorName, (perFloor.get(w.floorName) ?? 0) + 1);
  const text = [...perFloor.entries()].map(([f, n]) => `${n} ${n === 1 ? 'flygel' : 'flyglar'} på ${f.toLowerCase()}`).join(', ');
  return (
    <div className={model.simplified ? 'warn' : 'tip'} style={{ marginBottom: 10 }}>
      <b>Takkontroll:</b> taket består av {text}.
      {model.simplified && ' Husets form kunde inte delas upp – minst en yttervägg är sned, så taket blev en enkel rektangel.'}
      {crooked > 0 && (
        <>
          <br />
          {crooked} {crooked === 1 ? 'vägg är nästan men inte helt rak' : 'väggar är nästan men inte helt raka'} (högst 3° snett).
          <button
            style={{ marginTop: 6 }}
            onClick={() => useStore.getState().applyHouse((h) => ({ ...h, floors: h.floors.map(straightenWalls) }))}
          >
            Räta upp väggarna
          </button>
        </>
      )}
    </div>
  );
}
