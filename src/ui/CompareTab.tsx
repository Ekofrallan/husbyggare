// Fliken Jämför i Resultat: det hus du ritar nu (A) bredvid en annan variant (B) – den senast sparade
// versionen av samma hus, ett annat hus på servern eller en fil från datorn.
import { useEffect, useMemo, useRef, useState } from 'react';
import { buildPlanDrawing } from '../drawing/plan';
import { primToSvg } from '../drawing/svg';
import { readHouseFile } from '../io/file';
import { fetchHouse, formatTime, isDirty, listHouses, openFromServer, saveHouse, useRemote, type ServerHouse } from '../io/server';
import { sortedFloors } from '../model/levels';
import { detectRooms } from '../model/rooms';
import type { House } from '../model/types';
import { compareRows, costDiffs, houseFacts, roomDiffs, type CompareRow } from '../result/compare';
import { kr } from '../result/prices';

/** Vald variant B – kommer ihåg valet tills sidan laddas om */
let remembered: { src: string; house: House; label: string } | null = null;

const fmt = (n: number, d = 1) => n.toLocaleString('sv-SE', { maximumFractionDigits: d });

function show(v: number, unit: CompareRow['unit']) {
  switch (unit) {
    case 'kr':
      return kr(Math.round(v / 100) * 100);
    case 'm2':
      return `${fmt(v)} m²`;
    case 'st':
      return fmt(v, 0);
    case 'v':
      return `${fmt(v)} veckor`;
    case 'kwh':
      return `${fmt(Math.round(v / 100) * 100, 0)} kWh`;
    case 'ep':
      return v ? `${fmt(v, 0)} kWh/m²` : '–';
    case 'pct':
      return `${fmt(v)} %`;
  }
}

/** Skillnaden A − B med tecken, och om den är bra eller dålig för A */
function Diff({ r }: { r: CompareRow }) {
  // Skillnaden mellan talen så som de visas (avrundade), så att 17 600 mot 17 600 blir ”samma”
  const step = { kr: 100, kwh: 100, ep: 1, st: 1, m2: 0.1, v: 0.1, pct: 0.1 }[r.unit];
  const round = (v: number) => Math.round(v / step) * step;
  const d = round(r.a) - round(r.b);
  const tiny = Math.abs(d) < step / 2;
  if (tiny) return <span className="cmp-same">samma</span>;
  const good = r.better === null ? null : (d < 0) === (r.better === 'lower');
  const txt = show(Math.abs(d), r.unit);
  return <span className={good === null ? 'cmp-neutral' : good ? 'cmp-good' : 'cmp-bad'}>{(d > 0 ? '+' : '−') + txt}</span>;
}

/** En planritning i liten skala (samma skala för båda varianterna, så att storlekarna går att jämföra) */
function MiniPlan({ house, level, mmPerPx, mark }: { house: House; level: number; mmPerPx: number; mark: Set<string> }) {
  const floor = house.floors.find((f) => f.level === level);
  const svg = useMemo(() => {
    if (!floor || !floor.walls.length) return null;
    const rooms = detectRooms(floor);
    const d = buildPlanDrawing(floor, rooms, 100, house, { furniture: true });
    const b = d.bbox;
    // Rum som skiljer sig mellan varianterna får en gul ton
    const marked = rooms
      .filter((r) => mark.has(r.name.trim().toLowerCase()))
      .map((r) => `<polygon points="${r.inner.map((p) => `${p.x},${p.y}`).join(' ')}" fill="#ffe08a" fill-opacity="0.7"/>`)
      .join('');
    const w = b.maxX - b.minX;
    const h = b.maxY - b.minY;
    return {
      w: w / mmPerPx,
      html: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${b.minX} ${b.minY} ${w} ${h}" width="100%">${marked}${d.prims.map((p) => primToSvg(p, 100)).join('')}</svg>`,
    };
  }, [floor, house, mmPerPx, mark]);
  if (!svg) return <p className="note">Våningen finns inte i den här varianten.</p>;
  return <div className="cmp-plan" style={{ width: `${svg.w}px`, maxWidth: '100%' }} dangerouslySetInnerHTML={{ __html: svg.html }} />;
}

/** Hur bred planen är i mm – för att välja en gemensam skala */
function planWidth(house: House, level: number) {
  const f = house.floors.find((x) => x.level === level);
  if (!f || !f.walls.length) return 0;
  const b = buildPlanDrawing(f, detectRooms(f), 100, house).bbox;
  return b.maxX - b.minX;
}

export function CompareTab({ house }: { house: House }) {
  const link = useRemote((s) => s.link);
  const server = useRemote((s) => s.available);
  const [list, setList] = useState<ServerHouse[]>([]);
  const [other, setOther] = useState(remembered);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [allRooms, setAllRooms] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (server) listHouses().then(setList).catch(() => setList([]));
  }, [server, link?.id]);

  const choose = async (src: string) => {
    setError('');
    if (!src) {
      remembered = null;
      setOther(null);
      return;
    }
    if (src === 'fil') {
      fileRef.current?.click();
      return;
    }
    setBusy(true);
    try {
      const id = src === 'sparad' ? link!.id : src;
      const r = await fetchHouse(id);
      const label = src === 'sparad' ? `Sparad ${formatTime(r.savedAt)}` : r.name;
      remembered = { src, house: r.house, label };
      setOther(remembered);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  // Välj den sparade versionen direkt om inget annat är valt och huset finns på servern
  useEffect(() => {
    if (!other && link && server) void choose('sparad');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [link?.id, server]);

  const saveVariant = async () => {
    const base = house.name.replace(/ – variant \d+$/, '');
    const n = list.filter((h) => h.name.startsWith(`${base} – variant`)).length + 2;
    const name = prompt(
      'Det du har ritat sparas som ett nytt hus på servern, och du fortsätter rita i det. ' +
        'Originalet finns kvar som det senast sparades, och du jämför mot det här.\n\nNamn på varianten:',
      `${base} – variant ${n}`,
    );
    if (!name?.trim()) return;
    const origId = link?.id;
    const dirty = isDirty(house, link);
    if (dirty && origId && !confirm('Originalet har ändringar som inte är sparade. De följer med till varianten, och originalet behåller sin senast sparade version. Fortsätta?'))
      return;
    const id = await saveHouse(name.trim());
    if (!id) return;
    setList(await listHouses().catch(() => list));
    if (origId) await choose(origId);
  };

  const A = useMemo(() => houseFacts(house), [house]);
  const B = useMemo(() => (other ? houseFacts(other.house) : null), [other]);
  const rows = useMemo(() => (B ? compareRows(A, B) : []), [A, B]);
  const rooms = useMemo(() => (B ? roomDiffs(A, B, allRooms) : []), [A, B, allRooms]);
  const costs = useMemo(() => (B ? costDiffs(A, B) : []), [A, B]);
  const levels = useMemo(() => {
    if (!B) return [];
    const ls = new Set([...house.floors, ...B.house.floors].filter((f) => f.walls.length).map((f) => f.level));
    return [...ls].sort((x, y) => x - y);
  }, [house, B]);
  const mmPerPx = useMemo(() => {
    if (!B) return 1;
    const w = Math.max(1, ...levels.flatMap((l) => [planWidth(house, l), planWidth(B.house, l)]));
    return w / 380;
  }, [house, B, levels]);
  const floorName = (l: number) => sortedFloors(house).find((f) => f.level === l)?.name ?? B?.house.floors.find((f) => f.level === l)?.name ?? '';
  const marks = useMemo(() => {
    const m = new Map<number, Set<string>>();
    if (!B) return m;
    for (const r of roomDiffs(A, B)) {
      const s = m.get(r.level) ?? new Set<string>();
      s.add(r.name.trim().toLowerCase());
      m.set(r.level, s);
    }
    return m;
  }, [A, B]);
  const noMark = useMemo(() => new Set<string>(), []);
  const same = B && rows.every((r) => Math.abs(r.a - r.b) < 0.05) && rooms.length === 0;

  const others = list.filter((h) => h.id !== link?.id);
  const src = other?.src ?? '';

  return (
    <div className="compare">
      <p className="note">
        Så jämför du två varianter: tryck <b>Spara som ny variant</b>, ändra något i den nya, och jämför med originalet här. Du kan också välja
        vilket hus som helst på servern. <b>A</b> är det du ritar nu, <b>B</b> är det du jämför med.
      </p>
      <div className="result-options">
        <label className="field">
          <span>Jämför med (B)</span>
          <select value={src} disabled={busy} onChange={(e) => void choose(e.target.value)}>
            <option value="">Välj …</option>
            {link && <option value="sparad">Senast sparade versionen av det här huset</option>}
            {others.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
            {src === 'fil' && <option value="fil">{other?.label}</option>}
            <option value="fil">Fil från datorn …</option>
          </select>
        </label>
        {server && (
          <button onClick={() => void saveVariant()} title="Spara det du ritar som ett nytt hus och fortsätt rita i det">
            Spara som ny variant …
          </button>
        )}
        {other && other.src !== 'fil' && other.src !== 'sparad' && (
          <button
            onClick={async () => {
              if (isDirty(house, link) && !confirm(`”${house.name}” har ändringar som inte är sparade. Byta till B ändå? (Du kan ångra med Ctrl+Z.)`)) return;
              const prev = link?.id;
              await openFromServer(other.src);
              if (prev) await choose(prev);
            }}
            title="Öppna B och rita i det i stället – då blir det nuvarande huset B"
          >
            Byt till B
          </button>
        )}
        {busy && <span className="note">Hämtar …</span>}
      </div>
      {error && <p className="warn">{error}</p>}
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
            const h = await readHouseFile(f);
            remembered = { src: 'fil', house: h, label: `${h.name} (fil)` };
            setOther(remembered);
          } catch (err) {
            setError((err as Error).message);
          }
        }}
      />

      {!B ? (
        <p className="note">Välj vad du vill jämföra med.</p>
      ) : (
        <>
          {same && <p className="tip">Varianterna är lika i allt som jämförs här.</p>}
          <table className="qty result-table cmp-table">
            <thead>
              <tr>
                <th></th>
                <th className="num">A: {house.name}</th>
                <th className="num">B: {other!.label}</th>
                <th className="num">A jämfört med B</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <FragmentRow key={r.label} r={r} />
              ))}
            </tbody>
          </table>
          <p className="note">Grönt är bättre för A, rött sämre. Svart är bara en skillnad.</p>

          {costs.length > 0 && (
            <>
              <h3>Var kostnaden skiljer</h3>
              <table className="qty result-table cmp-table">
                <tbody>
                  {costs.map((c) => (
                    <tr key={c.title}>
                      <td>{c.title}</td>
                      <td className="num">{kr(Math.round(c.a / 100) * 100)}</td>
                      <td className="num">{kr(Math.round(c.b / 100) * 100)}</td>
                      <td className="num">
                        <Diff r={{ label: c.title, a: c.a, b: c.b, unit: 'kr', better: 'lower' }} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}

          <h3>Rummen</h3>
          <label className="check">
            <input type="checkbox" checked={allRooms} onChange={(e) => setAllRooms(e.target.checked)} /> Visa alla rum, även de som är lika
          </label>
          {rooms.length === 0 ? (
            <p className="note">Rummen har samma namn och storlek i båda varianterna.</p>
          ) : (
            <table className="qty result-table cmp-table">
              <tbody>
                {rooms.map((r, i) => (
                  <tr key={i}>
                    <td>
                      {r.name}
                      <small>{r.floor}</small>
                    </td>
                    <td className="num">{r.a === null ? <span className="cmp-neutral">finns inte</span> : `${fmt(r.a)} m²`}</td>
                    <td className="num">{r.b === null ? <span className="cmp-neutral">finns inte</span> : `${fmt(r.b)} m²`}</td>
                    <td className="num">
                      {r.a === null ? (
                        <span className="cmp-neutral">bara i B</span>
                      ) : r.b === null ? (
                        <span className="cmp-neutral">bara i A</span>
                      ) : (
                        <Diff r={{ label: r.name, a: r.a, b: r.b, unit: 'm2', better: null }} />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <h3>Planerna bredvid varandra</h3>
          {marks.size > 0 && <p className="note">Rummen som skiljer sig är markerade med gult.</p>}
          {levels.map((l) => (
            <div key={l} className="cmp-floor">
              <h4>{floorName(l)}</h4>
              <div className="cmp-plans">
                <figure>
                  <figcaption>A: {house.name}</figcaption>
                  <MiniPlan house={house} level={l} mmPerPx={mmPerPx} mark={marks.get(l) ?? noMark} />
                </figure>
                <figure>
                  <figcaption>B: {other!.label}</figcaption>
                  <MiniPlan house={B.house} level={l} mmPerPx={mmPerPx} mark={marks.get(l) ?? noMark} />
                </figure>
              </div>
            </div>
          ))}
          <p className="note">
            Budgeten räknas med varje variants egna val för tomt, lån och avgifter. Har du ändrat dem i bara den ena syns det i budgetraderna.
          </p>
        </>
      )}
    </div>
  );
}

function FragmentRow({ r }: { r: CompareRow }) {
  return (
    <>
      {r.group && (
        <tr className="grp">
          <td colSpan={4}>{r.group}</td>
        </tr>
      )}
      <tr>
        <td>
          {r.label}
          {r.hint && <small>{r.hint}</small>}
        </td>
        <td className="num">{show(r.a, r.unit)}</td>
        <td className="num">{show(r.b, r.unit)}</td>
        <td className="num">
          <Diff r={r} />
        </td>
      </tr>
    </>
  );
}
