import { stairGeometry, standUnder } from '../model/levels';
import type { Stair } from '../model/types';
import { add, mul } from '../model/geometry';

/**
 * Trappa i planen (rak, L eller U).
 * up      = trappa upp från denna våning (steg + gånglinje + pil + "UPP")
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
  const P = (pts: { x: number; y: number }[]) => pts.map((p) => `${p.x},${p.y}`).join(' ');
  const color = selected ? '#2f6fde' : mode === 'noFloor' ? '#c0392b' : '#22272e';
  const dash = mode === 'hole' ? `${px(6)} ${px(4)}` : undefined;
  const tperp = { x: -g.topDir.y, y: g.topDir.x };
  const head = add(g.top, mul(g.topDir, -Math.min(g.going, 300)));
  const hw = Math.min(s.width * 0.18, 200);
  const label = mode === 'hole' ? 'NED' : 'UPP';
  const labelAt = add(g.bottom, mul(g.dir, Math.min(600, g.before * g.going * 0.4 + 200)));
  const plain = (s.shape ?? 'rak') === 'rak';
  // Öppen trappa: var man kan stå upprätt under den (2,0 m) – från framkanten av det steget och uppåt
  const stand = mode !== 'hole' ? standUnder(s, g) : null;
  const standLine = stand?.step.front ?? null;
  return (
    <g>
      <polygon
        points={P(g.outline)}
        fill={mode === 'hole' ? '#ffffff' : '#fbfaf7'}
        fillOpacity={mode === 'hole' ? 0.6 : 1}
        stroke={color}
        strokeWidth={px(selected ? 2.5 : 1.5)}
        strokeDasharray={dash}
      />
      {g.steps.map((st, i) => (
        <polygon
          key={i}
          points={P(st.poly)}
          fill={st.kind === 'vilplan' && mode !== 'hole' ? '#efe9dd' : 'none'}
          stroke={color}
          strokeOpacity={mode === 'hole' ? 0.3 : 0.75}
          strokeWidth={px(1)}
        />
      ))}
      {mode !== 'hole' && (
        <>
          <polyline points={P(g.path)} fill="none" stroke={color} strokeWidth={px(1.5)} />
          <polygon points={P([g.top, add(head, mul(tperp, hw)), add(head, mul(tperp, -hw))])} fill={color} />
        </>
      )}
      {mode === 'hole' && plain && (
        <>
          <line x1={g.outline[0].x} y1={g.outline[0].y} x2={g.outline[2].x} y2={g.outline[2].y} stroke={color} strokeOpacity={0.4} strokeWidth={px(1)} strokeDasharray={dash} />
          <line x1={g.outline[1].x} y1={g.outline[1].y} x2={g.outline[3].x} y2={g.outline[3].y} stroke={color} strokeOpacity={0.4} strokeWidth={px(1)} strokeDasharray={dash} />
        </>
      )}
      {standLine && (
        <g pointerEvents="none">
          <title>Härifrån och uppåt i trappan kan man stå upprätt under den (2,0 m fri höjd)</title>
          <line
            x1={standLine[0].x}
            y1={standLine[0].y}
            x2={standLine[1].x}
            y2={standLine[1].y}
            stroke="#2f7d4f"
            strokeWidth={px(2)}
            strokeDasharray={`${px(5)} ${px(3)}`}
          />
          <text
            x={(standLine[0].x + standLine[1].x) / 2}
            y={(standLine[0].y + standLine[1].y) / 2}
            fontSize={px(10)}
            textAnchor="middle"
            dominantBaseline="middle"
            fill="#2f7d4f"
            fontWeight={600}
            stroke="#fbfaf7"
            strokeWidth={px(3)}
            paintOrder="stroke"
          >
            2,0 m fritt
          </text>
        </g>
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
