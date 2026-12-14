// Kontroll av planlösningen i panelen under Hus: anmärkningarna i grupper. Klick på en anmärkning
// visar stället på ritningen.
import { PLAN_CATS, type PlanIssue } from '../model/plancheck';
import { useStore } from '../store';
import { usePlanIssues } from './usePlanIssues';

export function PlanCheckSection() {
  const issues = usePlanIssues();
  const marks = useStore((s) => s.planMarks);
  const focus = useStore((s) => s.planFocus);
  const house = useStore((s) => s.house);
  const { setPlanMarks, focusPlanIssue } = useStore.getState();
  const floorName = (id?: string) => (house.floors.length > 1 ? house.floors.find((f) => f.id === id)?.name : undefined);
  const warns = issues?.filter((i) => i.level === 'warn').length ?? 0;
  const tips = (issues?.length ?? 0) - warns;
  const show = (i: PlanIssue) => focusPlanIssue(i.key, i.floorId, i.at);

  return (
    <>
      <h3>Kontroll av planlösningen</h3>
      {!issues ? (
        <p className="note">Kontrollerar …</p>
      ) : !house.floors.some((f) => f.walls.length) ? (
        <p className="note">Rita huset först.</p>
      ) : (
        <>
          <p className="plan-sum">
            {issues.length === 0 ? (
              'Inget att anmärka – bra!'
            ) : (
              <>
                {warns > 0 && <span className="plan-dot warn">{warns === 1 ? '1 sak att se över' : `${warns} saker att se över`}</span>}
                {tips > 0 && <span className="plan-dot info">{tips === 1 ? '1 tips' : `${tips} tips`}</span>}
              </>
            )}
          </p>
          {issues.length > 0 && (
            <label className="check">
              <input type="checkbox" checked={marks} onChange={(e) => setPlanMarks(e.target.checked)} />
              Visa på ritningen
            </label>
          )}
          {PLAN_CATS.map((c) => {
            const list = issues.filter((i) => i.cat === c.id);
            if (!list.length) return null;
            return (
              <div key={c.id} className="plan-cat">
                <h4>{c.label}</h4>
                <ul>
                  {list.map((i) => (
                    <li key={i.key}>
                      <button className={`plan-issue ${i.level}${focus === i.key ? ' active' : ''}`} onClick={() => show(i)} title={i.at ? 'Visa på ritningen' : undefined}>
                        <span className="plan-ico">{i.level === 'warn' ? '!' : 'i'}</span>
                        <span>
                          {i.text}
                          {i.at && floorName(i.floorId) && !i.text.includes(`(${floorName(i.floorId)})`) && <span className="muted"> · {floorName(i.floorId)}</span>}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
          <p className="note">
            Tumregler och Boverkets allmänna råd, inte ett intyg. Passager mäts mellan väggar, trappor och möbler – mattor och stolar
            räknas inte. Möblera huset för att få med plats framför möblerna och förvaring.
          </p>
        </>
      )}
    </>
  );
}
