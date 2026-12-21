// Anteckningarna (lapparna) i 3D: en gul lapp i brösthöjd där den sitter på ritningen.
// Klick på lappen byter till dess våning och visar den i panelen, där man kan svara och bocka av.
import { Html } from '@react-three/drei';
import { useEffect, useState } from 'react';
import { noteShort } from '../model/notes';
import type { Floor } from '../model/types';
import { useStore } from '../store';
import { MM } from './build';

/** Höjd över golvet där lappen hänger (mm) */
const NOTE_H = 1500;

export function Notes3D({ floors, elev }: { floors: Floor[]; elev: Map<string, number> }) {
  const selection = useStore((s) => s.selection);
  // Lapparna sätts upp en stund efter att 3D-bilden startat: monteras många Html på en gång medan
  // bilden byggs upp kan någon av dem tappas bort
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setReady(true), 100);
    return () => clearTimeout(t);
  }, []);
  if (!ready) return null;
  return (
    <group userData={{ noMeasure: true, ptHide: true }}>
      {floors.flatMap((f) =>
        (f.notes ?? []).map((n, i) => {
          const sel = selection?.kind === 'note' && selection.id === n.id;
          return (
            <Html key={n.id} position={[n.at.x * MM, ((elev.get(f.id) ?? 0) + NOTE_H) * MM, n.at.y * MM]} zIndexRange={[20, 0]}>
              <div
                className={`note3d${n.done ? ' done' : ''}${sel ? ' sel' : ''}`}
                title={`${f.name}: ${n.text}${n.by ? ` – ${n.by}` : ''}`}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  useStore.getState().focusNote(f.id, n.id);
                }}
              >
                {n.done ? '✓' : i + 1} {noteShort(n.text, 24)}
                {n.replies?.length ? ` 💬${n.replies.length}` : ''}
              </div>
            </Html>
          );
        }),
      )}
    </group>
  );
}
