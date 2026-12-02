import { stairGeometry } from '../model/levels';
import type { Stair } from '../model/types';
import { add, mul } from '../model/geometry';

/**
 * Trappa i planen.
 * up      = trappa upp från denna våning (steg + pil + "UPP")
 * hole    = trapphål på våningen ovanför (streckad kontur + "NED")
 * noFloor = trappa men ingen våning ovanför finns än (varnande färg)
 */
export function StairSymbol({
  s,
  f2f,
  px,
  mode,
  selected = false,
}: {
  s: Stair;
  f2f: number;
  px: (n: number) => number;
  mode: 'up' | 'hole' | 'noFloor';
  selected?: boolean;
}) {
  const g = stairGeometry(s, f2f);
  const pts = g.corners.map((p) => `${p.x},${p.y}`).join(' ');
  const color = selected ? '#2f6fde' : mode === 'noFloor' ? '#c0392b' : '#22272e';
  const dash = mode === 'hole' ? `${px(6)} ${px(4)}` : undefined;
  const head = add(g.top, mul(g.dir, -Math.min(g.going, 300)));
  const hw = Math.min(s.width * 0.18, 200);
  const label = mode === 'hole' ? 'NED' : 'UPP';
  const labelAt = add(g.bottom, mul(g.dir, Math.min(600, s.length * 0.2)));
  return (
    <g>
      <polygon
        points={pts}
        fill={mode === 'hole' ? '#ffffff' : '#fbfaf7'}
        fillOpacity={mode === 'hole' ? 0.6 : 1}
        stroke={color}
        strokeWidth={px(selected ? 2.5 : 1.5)}
        strokeDasharray={dash}
      />
      {g.lines.map(([a, b], i) => (
        <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={color} strokeOpacity={mode === 'hole' ? 0.35 : 0.8} strokeWidth={px(1)} />
      ))}
      {mode !== 'hole' && (
        <>
          <line x1={g.bottom.x} y1={g.bottom.y} x2={g.top.x} y2={g.top.y} stroke={color} strokeWidth={px(1.5)} />
          <polygon
            points={[g.top, add(head, mul(g.perp, hw)), add(head, mul(g.perp, -hw))].map((p) => `${p.x},${p.y}`).join(' ')}
            fill={color}
          />
        </>
      )}
      {mode === 'hole' && (
        <>
          <line x1={g.corners[0].x} y1={g.corners[0].y} x2={g.corners[2].x} y2={g.corners[2].y} stroke={color} strokeOpacity={0.4} strokeWidth={px(1)} strokeDasharray={dash} />
          <line x1={g.corners[1].x} y1={g.corners[1].y} x2={g.corners[3].x} y2={g.corners[3].y} stroke={color} strokeOpacity={0.4} strokeWidth={px(1)} strokeDasharray={dash} />
        </>
      )}
      <text
        x={labelAt.x}
        y={labelAt.y}
        fontSize={px(11)}
        textAnchor="middle"
        dominantBaseline="middle"
        fill={color}
        fontWeight={600}
        stroke="#fbfaf7"
        strokeWidth={px(3)}
        paintOrder="stroke"
      >
        {label}
      </text>
    </g>
  );
}
