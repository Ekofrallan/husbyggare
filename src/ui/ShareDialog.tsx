import { useEffect, useRef, useState } from 'react';
import { isDirty, shareLink, useRemote } from '../io/server';
import { useStore } from '../store';

/** Läslänken: skapa, kopiera och stäng av */
export function ShareDialog({ onClose }: { onClose: () => void }) {
  const link = useRemote((s) => s.link);
  const house = useStore((s) => s.house);
  const [share, setShare] = useState<{ url: string | null; outside: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const id = link?.id;

  const run = async (method: 'GET' | 'POST' | 'DELETE') => {
    if (!id) return;
    setBusy(true);
    setError(null);
    try {
      setShare(await shareLink(id, method));
      setCopied(false);
    } catch (e) {
      setError(`Det gick inte: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    setShare(null);
    void run('GET');
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const copy = async () => {
    const el = input.current;
    if (!el) return;
    el.select();
    // Utan https får sidan inte använda urklipp direkt, då fungerar det gamla sättet
    const ok = navigator.clipboard ? await navigator.clipboard.writeText(el.value).then(() => true, () => false) : false;
    setCopied(ok || document.execCommand('copy'));
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal archive">
        <header>
          <h2>Dela huset</h2>
          <button onClick={onClose}>Stäng</button>
        </header>
        <p className="note">
          Den som får länken kan titta på huset i 3D och gå runt i det, i mobilen eller på datorn, men inte ändra något. Budget, lån, lappar, texter,
          underlägg och rummens namn följer inte med.
        </p>
        {!link && <p className="warn">Spara huset på servern först, så går det att dela.</p>}
        {error && <p className="warn">{error}</p>}
        {link && share && !share.url && (
          <button className="primary" disabled={busy} onClick={() => void run('POST')}>
            Skapa en länk till ”{house.name}”
          </button>
        )}
        {link && share?.url && (
          <>
            <div className="share-row">
              <input ref={input} readOnly value={share.url} onFocus={(e) => e.target.select()} aria-label="Länken" />
              <button className="primary" onClick={() => void copy()}>
                {copied ? '✓ Kopierad' : 'Kopiera'}
              </button>
              <a className="button" href={share.url} target="_blank" rel="noreferrer">
                Prova
              </a>
            </div>
            {!share.outside && (
              <p className="warn">
                {['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
                  ? 'Den här länken fungerar bara på den här datorn, eftersom du har öppnat Husbyggare som ”localhost”. Öppna Husbyggare med datorns namn eller IP-adress i stället och kopiera länken därifrån.'
                  : 'Länken fungerar bara för den som når den här servern, alltså hemma eller via ert Tailscale.'}
              </p>
            )}
            <p className="note">
              Länken visar alltid huset som det senast sparades.
              {isDirty(house, link) && ' Du har ändringar som inte är sparade, de syns först när du sparar.'} Alla som har länken kan öppna den.
            </p>
            <div>
              <button
                className="danger"
                disabled={busy}
                onClick={() => confirm('Stäng av länken? Den slutar fungera för alla som har fått den. Skapar du en ny får den en annan adress.') && void run('DELETE')}
              >
                Stäng av länken
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
