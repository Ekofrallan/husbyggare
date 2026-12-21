// Anteckningar på ritningen: lappar som fästs på en plats i huset ("fråga om bärande vägg här").
// Man kan svara på en lapp och bocka av den när frågan är löst. Lapparna sparas per våning med huset,
// så alla som öppnar huset på servern ser dem.
import { dist } from './geometry';
import { newId } from './ops';
import type { Floor, House, Note, Point } from './types';

const NAME_KEY = 'husbyggare.name';

/** Namnet man skriver som (sparas i webbläsaren, så att var och en har sitt) */
export function myName(): string {
  try {
    return localStorage.getItem(NAME_KEY) ?? '';
  } catch {
    return '';
  }
}

export function setMyName(name: string) {
  try {
    localStorage.setItem(NAME_KEY, name.trim());
  } catch {
    /* privat läge: namnet sparas inte */
  }
}

export function addNote(floor: Floor, at: Point, text: string): { floor: Floor; id: string } {
  const id = newId('nt');
  const n: Note = { id, at: { x: Math.round(at.x), y: Math.round(at.y) }, text: text.trim(), by: myName() || undefined, time: Date.now() };
  return { floor: { ...floor, notes: [...(floor.notes ?? []), n] }, id };
}

export function updateNote(floor: Floor, id: string, patch: Partial<Note>): Floor {
  return { ...floor, notes: (floor.notes ?? []).map((n) => (n.id === id ? { ...n, ...patch } : n)) };
}

export function deleteNote(floor: Floor, id: string): Floor {
  return { ...floor, notes: (floor.notes ?? []).filter((n) => n.id !== id) };
}

export function replyNote(floor: Floor, id: string, text: string): Floor {
  const r = { text: text.trim(), by: myName() || undefined, time: Date.now() };
  return { ...floor, notes: (floor.notes ?? []).map((n) => (n.id === id ? { ...n, replies: [...(n.replies ?? []), r] } : n)) };
}

/** Lappen närmast punkten (inom tol mm) – lappen ritas ovanför sin punkt, så den träffas även där */
export function hitNote(floor: Floor, p: Point, tol: number, pinH: number): Note | null {
  let best: Note | null = null;
  let bd = Infinity;
  for (const n of floor.notes ?? []) {
    const head = { x: n.at.x, y: n.at.y - pinH };
    const d = Math.min(dist(p, n.at), dist(p, head));
    if (d < tol && d < bd) {
      best = n;
      bd = d;
    }
  }
  return best;
}

/** Hur många lappar som inte är avbockade i hela huset */
export function openNotes(house: House): number {
  return house.floors.reduce((s, f) => s + (f.notes ?? []).filter((n) => !n.done).length, 0);
}

/** "21 dec 14:32" – eller bara klockan om det är i dag */
export function noteTime(t: number): string {
  const d = new Date(t);
  const now = new Date();
  const hm = d.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return `i dag ${hm}`;
  const day = d.toLocaleDateString('sv-SE', { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
  return `${day} ${hm}`;
}

/** Kort text till lappen på ritningen */
export function noteShort(text: string, max = 28): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1).trimEnd() + '…' : t;
}
