// Spara och öppna hus på servern (när appen körs via server/server.mjs).
// Utan server faller Spara tillbaka på att ladda ner en fil.
import { create } from 'zustand';
import { isHouse, useStore } from '../store';
import type { House } from '../model/types';
import { saveHouseToFile } from './file';
import { VIEWER } from '../viewer';

export interface ServerHouse {
  id: string;
  name: string;
  rev: number;
  savedAt: string;
  floors: number;
}

interface Link {
  id: string;
  rev: number;
  savedAt: string;
  /** Kontrollsumma för huset som det såg ut när det sparades/öppnades */
  hash: string;
}

interface RemoteState {
  /** null = vet inte än, false = ingen server (t.ex. utvecklingsläge utan server) */
  available: boolean | null;
  link: Link | null;
  busy: boolean;
  /** Hur många andra (datorer eller flikar) som har samma hus öppet just nu, och hur många av dem som har osparade ändringar */
  others: number;
  othersDirty: number;
}

const LINK_KEY = 'husbyggare.server.v1';

function loadLink(): Link | null {
  if (VIEWER) return null;
  try {
    const l = JSON.parse(localStorage.getItem(LINK_KEY) ?? 'null');
    return l && typeof l.id === 'string' ? l : null;
  } catch {
    return null;
  }
}

export const useRemote = create<RemoteState>(() => ({ available: null, link: loadLink(), busy: false, others: 0, othersDirty: 0 }));

/** Den här flikens id för "vem har huset öppet" */
const CLIENT = Math.random().toString(36).slice(2, 12);
let presenceFor: string | null = null;

/** Berätta för servern att vi har huset öppet (och om vi har osparade ändringar). Svaret: hur många andra. */
async function heartbeat() {
  const { link, available } = useRemote.getState();
  if (!available) return;
  // Bytt hus: säg hej då till det förra
  if (presenceFor && presenceFor !== link?.id) {
    void call('POST', `/api/presence/${presenceFor}`, { client: CLIENT, leave: true }).catch(() => {});
    presenceFor = null;
  }
  if (!link || document.visibilityState === 'hidden') {
    if (!link) useRemote.setState({ others: 0, othersDirty: 0 });
    return;
  }
  presenceFor = link.id;
  const dirty = isDirty(useStore.getState().house, link);
  const r = await call<{ others?: number; dirty?: number }>('POST', `/api/presence/${link.id}`, { client: CLIENT, dirty }).catch(() => null);
  if (r?.status === 200) useRemote.setState({ others: r.data.others ?? 0, othersDirty: r.data.dirty ?? 0 });
}

function startPresence() {
  void heartbeat();
  setInterval(() => void heartbeat(), 20000);
  // Direkt när man öppnar eller sparar ett annat hus
  let lastId = useRemote.getState().link?.id;
  useRemote.subscribe((s) => {
    if (s.link?.id !== lastId) {
      lastId = s.link?.id;
      void heartbeat();
    }
  });
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void heartbeat());
  window.addEventListener('pagehide', () => {
    if (presenceFor) navigator.sendBeacon?.(`/api/presence/${presenceFor}`, new Blob([JSON.stringify({ client: CLIENT, leave: true })], { type: 'application/json' }));
  });
}

function setLink(link: Link | null) {
  useRemote.setState({ link });
  if (link) localStorage.setItem(LINK_KEY, JSON.stringify(link));
  else localStorage.removeItem(LINK_KEY);
}

/** Enkel kontrollsumma (FNV-1a) – räcker för att se om huset ändrats sedan det sparades */
export function houseHash(h: House): string {
  const s = JSON.stringify(h);
  let x = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    x ^= s.charCodeAt(i);
    x = Math.imul(x, 0x01000193);
  }
  return (x >>> 0).toString(16) + ':' + s.length;
}

/** Osparade ändringar? Ett tomt hus som aldrig sparats räknas inte. */
export const isDirty = (h: House, link: Link | null) =>
  link ? houseHash(h) !== link.hash : h.floors.some((f) => f.walls.length > 0 || (f.furniture?.length ?? 0) > 0);

async function call<T>(method: string, url: string, body?: unknown): Promise<{ status: number; data: T }> {
  const r = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = (await r.json().catch(() => ({}))) as T;
  return { status: r.status, data };
}

export const formatTime = (iso: string) => {
  const d = new Date(iso);
  const today = new Date().toDateString() === d.toDateString();
  return today
    ? 'i dag ' + d.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleString('sv-SE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

/** Ladda upp en bild (data-URL) till servern. Ger bildens adress, eller null om det inte gick. */
export async function uploadImage(dataUrl: string): Promise<string | null> {
  if (!useRemote.getState().available || !dataUrl.startsWith('data:')) return null;
  const r = await call<{ url?: string }>('POST', '/api/images', { dataUrl }).catch(() => null);
  return r?.status === 200 && r.data.url ? r.data.url : null;
}

/** Egna material med bilden inbakad i huset flyttas till servern (huset blir mycket mindre) */
async function imagesToServer(house: House): Promise<House> {
  const mats = house.materials ?? [];
  if (!mats.some((m) => m.dataUrl.startsWith('data:'))) return house;
  const materials = await Promise.all(mats.map(async (m) => (m.dataUrl.startsWith('data:') ? { ...m, dataUrl: (await uploadImage(m.dataUrl)) ?? m.dataUrl } : m)));
  return { ...house, materials };
}

/** Hämta ett hus från servern och öppna det */
export async function openFromServer(id: string) {
  const { status, data } = await call<{ id: string; rev: number; savedAt: string; house: House; error?: string }>('GET', `/api/houses/${id}`);
  if (status !== 200 || !isHouse(data.house)) throw new Error(data.error ?? 'Kunde inte öppna huset.');
  useStore.getState().load(data.house);
  setLink({ id: data.id, rev: data.rev, savedAt: data.savedAt, hash: houseHash(data.house) });
  setTimeout(() => useStore.getState().fitView(), 0);
}

/** Hämta ett hus från servern utan att öppna det (t.ex. för att jämföra) */
export async function fetchHouse(id: string): Promise<{ house: House; name: string; savedAt: string }> {
  const { status, data } = await call<{ house: House; savedAt: string; error?: string }>('GET', `/api/houses/${id}`);
  if (status !== 200 || !isHouse(data.house)) throw new Error(data.error ?? 'Kunde inte hämta huset.');
  return { house: data.house, name: data.house.name, savedAt: data.savedAt };
}

export async function listHouses(): Promise<ServerHouse[]> {
  const { status, data } = await call<ServerHouse[]>('GET', '/api/houses');
  if (status !== 200) throw new Error('Kunde inte hämta husen från servern.');
  return data;
}

export async function deleteFromServer(id: string) {
  const { status } = await call('DELETE', `/api/houses/${id}`);
  if (status !== 200) throw new Error('Kunde inte ta bort huset.');
  if (useRemote.getState().link?.id === id) setLink(null);
}

/** Läslänken till ett hus: hämta, skapa eller stäng av. Ger adressen (null = ingen länk) och om den når utanför nätverket. */
export async function shareLink(id: string, method: 'GET' | 'POST' | 'DELETE'): Promise<{ url: string | null; outside: boolean }> {
  const { status, data } = await call<{ token: string | null; base: string | null; error?: string }>(method, `/api/houses/${id}/share`);
  if (status !== 200) throw new Error(data.error ?? 'Servern svarade inte som väntat.');
  return { url: data.token ? `${data.base ?? location.origin}/visa/${data.token}` : null, outside: !!data.base };
}

/** Huset kopplas loss från servern (t.ex. efter Nytt eller Öppna fil) */
export const unlinkHouse = () => setLink(null);

type SaveResult = { id: string; rev: number; savedAt: string; error?: string };

/**
 * Spara: till servern om den finns (samma hus igen, eller ett nytt), annars som fil.
 * asCopy sparar som ett nytt hus – med en text som namn på kopian. Ger det nya husets id.
 */
export async function saveHouse(asCopy: boolean | string = false): Promise<string | null> {
  const r = useRemote.getState();
  if (r.busy) return null;
  if (!r.available) {
    saveHouseToFile(useStore.getState().house);
    return null;
  }
  useRemote.setState({ busy: true });
  try {
    let house = useStore.getState().house;
    // Egna materialbilder sparas som egna filer på servern i stället för inuti huset
    const moved = await imagesToServer(house);
    if (moved !== house) {
      house = moved;
      useStore.setState({ house });
    }
    const post = async (h: House) => {
      const res = await call<SaveResult>('POST', '/api/houses', { house: h });
      if (res.status !== 201) throw new Error(res.data.error ?? 'Kunde inte spara.');
      return res.data;
    };
    let saved: SaveResult;
    if (asCopy || !r.link) {
      if (asCopy) {
        house = { ...house, name: typeof asCopy === 'string' ? asCopy : `${house.name} (kopia)` };
        useStore.setState({ house });
      }
      saved = await post(house);
    } else {
      let res = await call<SaveResult>('PUT', `/api/houses/${r.link.id}`, { house, baseRev: r.link.rev });
      if (res.status === 409) {
        const other = res.data as unknown as { savedAt: string };
        const overwrite = confirm(
          `”${house.name}” har sparats från en annan dator (${formatTime(other.savedAt)}) efter att du öppnade det.\n\n` +
            'OK = skriv över med din version (den andra finns kvar i historiken på servern)\n' +
            'Avbryt = spara din version som en kopia',
        );
        if (overwrite) res = await call<SaveResult>('PUT', `/api/houses/${r.link.id}`, { house, force: true });
        else {
          house = { ...house, name: `${house.name} (kopia)` };
          useStore.setState({ house });
          res = { status: 200, data: await post(house) };
        }
      }
      if (res.status !== 200) throw new Error(res.data.error ?? 'Kunde inte spara.');
      saved = res.data;
    }
    setLink({ id: saved.id, rev: saved.rev, savedAt: saved.savedAt, hash: houseHash(house) });
    return saved.id;
  } catch (err) {
    alert(`Kunde inte spara på servern: ${(err as Error).message}\n\nHuset finns kvar i webbläsaren. Du kan också välja Spara som fil.`);
    return null;
  } finally {
    useRemote.setState({ busy: false });
  }
}

/** Versionen som användaren valde att inte hämta (frågar inte igen för samma) */
let ignoredRev = 0;

/**
 * Har huset sparats från en annan dator sedan vi öppnade det? Är det inte ändrat här hämtas den nya
 * versionen direkt, annars frågar vi.
 */
async function checkNewer() {
  const link = useRemote.getState().link;
  if (!link || useRemote.getState().busy) return;
  const { status, data } = await call<{ id: string; rev: number; savedAt: string; house: House }>('GET', `/api/houses/${link.id}`).catch(
    () => ({ status: 0, data: null as never }),
  );
  if (status === 404) {
    setLink(null);
    return;
  }
  if (status !== 200 || data.rev <= link.rev || data.rev === ignoredRev) return;
  const house = useStore.getState().house;
  if (
    !isDirty(house, link) ||
    confirm(
      `”${data.house.name}” har sparats från en annan dator (${formatTime(data.savedAt)}).\n\n` +
        'OK = hämta den versionen (dina osparade ändringar här går att ångra med Ctrl+Z)\nAvbryt = fortsätt med din version',
    )
  ) {
    useStore.getState().load(data.house);
    setLink({ id: data.id, rev: data.rev, savedAt: data.savedAt, hash: houseHash(data.house) });
  } else {
    // Fortsätt här; vid nästa sparning frågar servern om överskrivning
    ignoredRev = data.rev;
  }
}

/** Körs när appen startar: finns servern? Och när fönstret får fokus: nyare version från annan dator? */
export async function initServer() {
  try {
    const r = await fetch('/api/health');
    useRemote.setState({ available: r.ok && (await r.json()).ok === true });
  } catch {
    useRemote.setState({ available: false });
  }
  if (!useRemote.getState().available) return;
  await checkNewer();
  startPresence();
  let last = Date.now();
  window.addEventListener('focus', () => {
    if (Date.now() - last < 5000) return;
    last = Date.now();
    void checkNewer();
  });
}
