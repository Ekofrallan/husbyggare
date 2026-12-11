import { furnCorners, furnDef, scaledLines, scaledParts, toPlan } from '../model/furniture';
import type { Furniture, Point } from '../model/types';

const pts = (p: Point[]) => p.map((q) => `${q.x},${q.y}`).join(' ');

/** Ljusare variant av en färg för 2D-fyllning */
function tint(hex: string, amt = 0.45) {
  if (!hex.startsWith('#')) return '#e8eef5';
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => Math.round(c + (255 - c) * amt);
  return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

/** Möbel sedd uppifrån, i planens koordinater (mm) */
export function FurnitureSymbol({
  f,
  px,
  selected = false,
  ghost = false,
}: {
  f: Furniture;
  px: (n: number) => number;
  selected?: boolean;
  ghost?: boolean;
}) {
  const parts = scaledParts(f)
    .filter((p) => p.plan !== false)
    .sort((a, b) => a.z1 - b.z1);
  const plant = furnDef(f.type)?.plant;
  const stroke = selected ? '#2f6fde' : plant ? '#4f6b3e' : '#3b4048';
  const sw = px(selected ? 2 : 1);
  return (
    <g opacity={ghost ? 0.6 : 1}>
      {!plant && <polygon points={pts(furnCorners(f))} fill={tint(f.color, 0.7)} stroke={stroke} strokeWidth={sw} />}
      {parts.map((p, i) => {
        const fill = p.c === 'main' ? tint(f.color) : p.c === 'glass' ? 'none' : p.c === 'mirror' ? '#dfe7ec' : tint(p.c, 0.25);
        if (p.s !== 'box') {
          const c = toPlan(f, { x: p.x, y: p.y });
          return (
            <ellipse
              key={i}
              cx={c.x}
              cy={c.y}
              rx={p.w / 2}
              ry={p.d / 2}
              transform={`rotate(${f.rotation} ${c.x} ${c.y})`}
              fill={fill}
              stroke={stroke}
              strokeWidth={sw * 0.8}
            />
          );
        }
        const corners = [
          { x: p.x - p.w / 2, y: p.y - p.d / 2 },
          { x: p.x + p.w / 2, y: p.y - p.d / 2 },
          { x: p.x + p.w / 2, y: p.y + p.d / 2 },
          { x: p.x - p.w / 2, y: p.y + p.d / 2 },
        ].map((q) => toPlan(f, q));
        return <polygon key={i} points={pts(corners)} fill={fill} stroke={stroke} strokeWidth={sw * 0.8} />;
      })}
      {scaledLines(f).map(([a, b], i) => (
        <line key={`l${i}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={stroke} strokeWidth={sw * 0.8} />
      ))}
    </g>
  );
}
