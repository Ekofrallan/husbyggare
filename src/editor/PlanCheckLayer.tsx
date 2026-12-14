// Markeringar på ritningen från kontrollen av planlösningen: rött = bör rättas, blått = tips.
// Vid trånga passager står den uppmätta bredden bredvid.
import type { PlanIssue } from '../model/plancheck';
import type { Point } from '../model/types';
import { useStore } from '../store';

export const PLAN_WARN = '#c0392b';
export const PLAN_INFO = '#2f6fa8';

export function PlanCheckLayer({ issues, floorId, toScreen }: { issues: PlanIssue[]; floorId: string; toScreen: (p: Point) => Point }) {
  const focus = useStore((s) => s.planFocus);
  const here = issues.filter((i) => i.at && (!i.floorId || i.floorId === floorId));
  // Den valda ritas sist så att den hamnar överst
  here.sort((a, b) => (a.key === focus ? 1 : 0) - (b.key === focus ? 1 : 0));
  return (
    <g className="plan-marks">
      {here.map((i) => {
        const s = toScreen(i.at!);
        const col = i.level === 'warn' ? PLAN_WARN : PLAN_INFO;
        const sel = i.key === focus;
        return (
          <g key={i.key} onClick={() => useStore.getState().focusPlanIssue(i.key)} style={{ cursor: 'pointer' }}>
            <title>{i.text}</title>
            {sel && <circle cx={s.x} cy={s.y} r={19} fill="none" stroke={col} strokeWidth={2} opacity={0.6} className="plan-mark-pulse" />}
            <circle cx={s.x} cy={s.y} r={sel ? 12 : 10} fill={col} stroke="#fff" strokeWidth={2} />
            <text x={s.x} y={s.y + 0.5} textAnchor="middle" dominantBaseline="middle" fontSize={sel ? 14 : 12} fontWeight={700} fill="#fff">
              {i.level === 'warn' ? '!' : 'i'}
            </text>
            {i.width != null && (
              <text x={s.x + 15} y={s.y + 0.5} dominantBaseline="middle" fontSize={12} fontWeight={700} fill={col} stroke="#fff" strokeWidth={3} paintOrder="stroke">
                {Math.round(i.width / 50) * 5} cm
              </text>
            )}
          </g>
        );
      })}
    </g>
  );
}
