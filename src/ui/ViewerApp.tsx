import { lazy, Suspense, useEffect, useState } from 'react';
import { isHouse, useStore } from '../store';

const View3D = lazy(() => import('../view3d/View3D'));

/** Sidan bakom en läslänk: huset i 3D, att snurra på och gå runt i. Inget går att ändra. */
export function ViewerApp({ token }: { token: string }) {
  const [state, setState] = useState<'laddar' | 'klar' | 'slut' | 'fel'>('laddar');
  const name = useStore((s) => s.house.name);

  useEffect(() => {
    let gone = false;
    fetch(`/api/share/${token}`)
      .then(async (r) => {
        const data = r.ok ? await r.json() : null;
        if (gone) return;
        if (r.status === 404) return setState('slut');
        if (!isHouse(data?.house)) return setState('fel');
        useStore.getState().load(data.house);
        const top = [...data.house.floors].sort((a, b) => b.level - a.level)[0];
        // Hela huset med taket på. Klick i 3D ska inte markera något.
        useStore.setState({ floorId: top.id, setSelection: () => {} });
        document.title = data.house.name;
        setState('klar');
      })
      .catch(() => !gone && setState('fel'));
    return () => {
      gone = true;
    };
  }, [token]);

  if (state === 'slut' || state === 'fel')
    return (
      <div className="viewer-message">
        <h1>{state === 'slut' ? 'Länken gäller inte längre' : 'Huset kunde inte visas'}</h1>
        <p>{state === 'slut' ? 'Be den som skickade länken om en ny.' : 'Kontrollera att du har internet och försök igen.'}</p>
        {state === 'fel' && <button onClick={() => location.reload()}>Försök igen</button>}
      </div>
    );
  return (
    <div className="viewer">
      <h1>{state === 'klar' ? name : 'Hämtar huset …'}</h1>
      {state === 'klar' && (
        <Suspense fallback={<div className="loading">Laddar 3D …</div>}>
          <View3D viewer />
        </Suspense>
      )}
    </div>
  );
}
