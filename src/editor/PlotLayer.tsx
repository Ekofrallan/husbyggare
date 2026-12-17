// Tomtgränsen i ritytan: streck-prick-linje som på en karta, och när man arbetar med tomten även
// sidornas längd och husets avstånd till varje gräns (rött när huset står för nära).
import type { PlotCheck } from '../model/plot';
import type { Point } from '../model/types';
import { formatM } from './format';

export const PLOT_COLOR = '#3f6b2f';
const TOO_CLOSE = '#c0392b';

const polyPts = (pts: Point[]) => pts.map((p) => `${p.x},${p.y}`).join(' ');

export function PlotLayer({ pts, info, px, edit, dims, prick = [] }: { pts: Point[]; info: PlotCheck | null; px: (n: number) => number; edit: boolean; dims: boolean; prick?: { poly: Point[] }[] }) {
  const fs = px(11);
  return (
    <g style={{ pointerEvents: 'none' }}>
      {prick.length > 0 && (
        <>
          <defs>
            <pattern id="prickmark" width={500} height={500} patternUnits="userSpaceOnUse">
              <circle cx={125} cy={125} r={45} fill={PLOT_COLOR} opacity={0.7} />
              <circle cx={375} cy={375} r={45} fill={PLOT_COLOR} opacity={0.7} />
            </pattern>
          </defs>
          {prick.map((p, i) => (
            <polygon key={'pr' + i} points={polyPts(p.poly)} fill="url(#prickmark)" stroke={PLOT_COLOR} strokeWidth={px(1)} strokeOpacity={0.6}>
              <title>Prickmark – får inte bebyggas</title>
            </polygon>
          ))}
        </>
      )}
      <polygon
        points={polyPts(pts)}
        fill={edit ? 'rgba(90,140,60,0.06)' : 'none'}
        stroke={PLOT_COLOR}
        strokeWidth={px(edit ? 2.5 : 1.8)}
        strokeDasharray={`${px(16)} ${px(4)} ${px(2)} ${px(4)}`}
        strokeLinejoin="round"
      />
      {pts.map((p, i) =>
        edit ? (
          <circle key={i} cx={p.x} cy={p.y} r={px(6)} fill="#fff" stroke={PLOT_COLOR} strokeWidth={px(2)} />
        ) : (
          <circle key={i} cx={p.x} cy={p.y} r={px(2.5)} fill={PLOT_COLOR} />
        ),
      )}
      {/* Sidornas längd, utanför tomten */}
      {edit &&
        info?.sides.map((s) => {
          const m = { x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 };
          const dx = s.b.x - s.a.x, dy = s.b.y - s.a.y;
          const l = Math.hypot(dx, dy) || 1;
          // Normal utåt: tomtgränsen kan vara ritad med- eller moturs
          const sign = signedArea(pts) > 0 ? -1 : 1;
          const n = { x: (-dy / l) * sign, y: (dx / l) * sign };
          let ang = (Math.atan2(dy, dx) * 180) / Math.PI;
          if (ang > 90) ang -= 180;
          if (ang < -90) ang += 180;
          const p = { x: m.x + n.x * px(12), y: m.y + n.y * px(12) };
          return (
            <text key={'l' + s.index} x={p.x} y={p.y} transform={`rotate(${ang} ${p.x} ${p.y})`} textAnchor="middle" dominantBaseline="middle" fontSize={fs} fill={PLOT_COLOR} fontWeight={600}>
              {formatM(s.length)}
            </text>
          );
        })}
      {/* Husets avstånd till varje gräns */}
      {dims &&
        info &&
        !info.empty &&
        info.sides
          .filter((s) => s.d > 1 && s.d < 60000)
          .map((s) => {
            const col = s.tooClose ? TOO_CLOSE : '#4a5560';
            // Korta avstånd: texten utanför gränsen så att den inte skymmer eller krockar
            const short = s.d < px(70);
            const u = { x: (s.to.x - s.from.x) / s.d, y: (s.to.y - s.from.y) / s.d };
            const m = short ? { x: s.to.x + u.x * px(22), y: s.to.y + u.y * px(22) } : { x: (s.from.x + s.to.x) / 2, y: (s.from.y + s.to.y) / 2 };
            return (
              <g key={'d' + s.index}>
                <line x1={s.from.x} y1={s.from.y} x2={s.to.x} y2={s.to.y} stroke={col} strokeWidth={px(1.2)} strokeDasharray={`${px(4)} ${px(3)}`} />
                <circle cx={s.to.x} cy={s.to.y} r={px(2.5)} fill={col} />
                <rect x={m.x - px(26)} y={m.y - px(8)} width={px(52)} height={px(16)} rx={px(3)} fill="#fff" fillOpacity={0.9} stroke={col} strokeWidth={px(1)} />
                <text x={m.x} y={m.y} textAnchor="middle" dominantBaseline="middle" fontSize={fs} fill={col} fontWeight={700}>
                  {formatM(s.d)}
                </text>
              </g>
            );
          })}
    </g>
  );
}

function signedArea(pts: Point[]) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    s += a.x * b.y - a.y * b.x;
  }
  return s;
}

/** Tomtgränsen som håller på att ritas */
export function PlotDraft({ pts, hover, px }: { pts: Point[]; hover: Point | null; px: (n: number) => number }) {
  const all = hover ? [...pts, hover] : pts;
  return (
    <g style={{ pointerEvents: 'none' }}>
      <polyline points={polyPts(all)} fill="none" stroke={PLOT_COLOR} strokeWidth={px(2)} strokeDasharray={`${px(16)} ${px(4)} ${px(2)} ${px(4)}`} />
      {pts.map((p, i) => (
        <circle key={i} cx={p.x} cy={p.y} r={px(i === 0 && pts.length >= 3 ? 8 : 5)} fill={i === 0 && pts.length >= 3 ? '#e8f3df' : '#fff'} stroke={PLOT_COLOR} strokeWidth={px(2)} />
      ))}
      {hover && pts.length > 0 && (
        <text x={(pts[pts.length - 1].x + hover.x) / 2} y={(pts[pts.length - 1].y + hover.y) / 2 - px(8)} textAnchor="middle" fontSize={px(12)} fill={PLOT_COLOR} fontWeight={700}>
          {formatM(Math.hypot(hover.x - pts[pts.length - 1].x, hover.y - pts[pts.length - 1].y))}
        </text>
      )}
    </g>
  );
}
