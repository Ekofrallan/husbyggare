import { useEffect, useRef, useState } from 'react';
import { readHouseFile, saveHouseToFile } from '../io/file';
import { deleteFromServer, formatTime, isDirty, listHouses, openFromServer, saveHouse, unlinkHouse, useRemote, type ServerHouse } from '../io/server';
import { useStore } from '../store';

/** Husarkivet på servern: öppna, ta bort, spara som kopia – och öppna/spara fil på datorn */
export function OpenDialog({ onClose }: { onClose: () => void }) {
  const [list, setList] = useState<ServerHouse[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const link = useRemote((s) => s.link);
  const house = useStore((s) => s.house);
  const fileRef = useRef<HTMLInputElement>(null);

  const refresh = () =>
    listHouses()
      .then(setList)
      .catch((e: Error) => setError(e.message));
  useEffect(() => {
    void refresh();
  }, []);

  const unsaved = isDirty(house, link);
  const okToLeave = () =>
    !unsaved || confirm(`”${house.name}” har ändringar som inte är sparade på servern. Öppna ändå? (Du kan ångra med Ctrl+Z.)`);

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal archive">
        <header>
          <h2>Sparade hus</h2>
          <button onClick={onClose}>Stäng</button>
        </header>
        <p className="note">Husen sparas på servern och syns från alla era datorer.</p>
        {error && <p className="warn">{error}</p>}
        {!list && !error && <p className="note">Hämtar…</p>}
        {list && list.length === 0 && <p className="note">Inga hus sparade än. Tryck Spara så hamnar det här.</p>}
        {list && list.length > 0 && (
          <ul className="house-list">
            {list.map((h) => (
              <li key={h.id} className={link?.id === h.id ? 'current' : ''}>
                <div className="house-info">
                  <b>{h.name}</b>
                  <span>
                    {h.floors} {h.floors === 1 ? 'våning' : 'våningar'} · sparat {formatTime(h.savedAt)} · version {h.rev}
                    {link?.id === h.id && ' · öppet nu'}
                  </span>
                </div>
                <button
                  className="primary"
                  onClick={async () => {
                    if (!okToLeave()) return;
                    try {
                      await openFromServer(h.id);
                      onClose();
                    } catch (e) {
                      setError((e as Error).message);
                    }
                  }}
                >
                  Öppna
                </button>
                <button
                  className="danger"
                  onClick={async () => {
                    if (!confirm(`Ta bort ”${h.name}” från servern? (Det läggs i serverns papperskorg och kan räddas därifrån.)`)) return;
                    try {
                      await deleteFromServer(h.id);
                      void refresh();
                    } catch (e) {
                      setError((e as Error).message);
                    }
                  }}
                >
                  Ta bort
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="row">
          <button
            onClick={async () => {
              await saveHouse(true);
              void refresh();
            }}
          >
            Spara som kopia
          </button>
          <span style={{ flex: 1 }} />
          <button onClick={() => fileRef.current?.click()}>Öppna fil från datorn…</button>
          <button onClick={() => saveHouseToFile(useStore.getState().house)}>Spara som fil</button>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f || !okToLeave()) return;
            try {
              useStore.getState().load(await readHouseFile(f));
              unlinkHouse();
              setTimeout(() => useStore.getState().fitView(), 0);
              onClose();
            } catch (err) {
              alert((err as Error).message);
            }
          }}
        />
      </div>
    </div>
  );
}
