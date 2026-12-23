// Små ikoner till verktygsraden (ritade som enkla linjer, följer knappens färg)
import type { Tool } from '../store';

const P = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

const PATHS: Record<string, React.ReactNode> = {
  select: <path {...P} d="M4 2.5 V13 L6.8 10.4 L8.8 14.5 L10.6 13.6 L8.7 9.6 H12.4 Z" />,
  rect: <rect {...P} x={2.5} y={3.5} width={11} height={9} strokeWidth={2.2} />,
  wall: <path {...P} d="M2.5 11.5 L11.5 2.5 L13.5 4.5 L4.5 13.5 Z" />,
  matt: (
    <>
      <path {...P} d="M1.8 10.5 L10.5 1.8 L14.2 5.5 L5.5 14.2 Z" />
      <path {...P} d="M4.6 7.7 L6.2 9.3 M6.9 5.4 L8 6.5 M9.2 3.1 L10.8 4.7" strokeWidth={1.1} />
    </>
  ),
  lapp: (
    <>
      <path {...P} d="M2.5 2.5 H13.5 V10 L10 13.5 H2.5 Z" />
      <path {...P} d="M13.5 10 H10 V13.5 M5 6 H11 M5 8.5 H8.5" strokeWidth={1.2} />
    </>
  ),
  text: (
    <>
      <path {...P} d="M2.5 4 V2.5 H9.5 V4 M6 2.5 V10.5 M4.5 10.5 H7.5" />
      <path {...P} d="M9.5 13.5 L14 9 M14 9 H11 M14 9 V12" strokeWidth={1.2} />
    </>
  ),
  zon: (
    <>
      <rect {...P} x={2} y={3} width={12} height={10} />
      <path {...P} d="M8 3.5 V12.5" strokeDasharray="1.8 1.6" />
    </>
  ),
  grund: (
    <>
      <rect {...P} x={2} y={8.5} width={12} height={5} />
      <path {...P} d="M4 13.5 L7 8.5 M8 13.5 L11 8.5 M12 13.5 L14 10" strokeWidth={1.1} />
      <path {...P} d="M4 8.5 V4 H12 V8.5" strokeDasharray="1.6 1.4" strokeWidth={1.1} />
    </>
  ),
  uppfart: (
    <>
      <path {...P} d="M3 14.5 C3 9 12 9.5 12 2" />
      <path {...P} d="M7.5 14.5 C7.5 11.5 15 11 15 4.5" strokeWidth={1.1} />
      <path {...P} d="M5.3 13 C6 10.5 10.5 10 12.3 6" strokeDasharray="1.4 1.6" strokeWidth={0.9} />
    </>
  ),
  balkong: (
    <>
      <path {...P} d="M2 3 V14 M2 9.5 H14 M4.5 9.5 V5 H13.5 V9.5 M7.5 5 V9.5 M10.5 5 V9.5" strokeWidth={1.3} />
      <path {...P} d="M12.5 9.5 V14" />
    </>
  ),
  door: (
    <>
      <path {...P} d="M3 14 V3" strokeWidth={2} />
      <path {...P} d="M3 3 A11 11 0 0 1 14 14" strokeWidth={1.1} />
      <path {...P} d="M2 14 H14.5" />
    </>
  ),
  window: (
    <>
      <rect {...P} x={1.8} y={6} width={12.4} height={4} />
      <path {...P} d="M1.8 8 H14.2" strokeWidth={1.1} />
    </>
  ),
  stair: <path {...P} d="M2 14 H5 V11 H8 V8 H11 V5 H14 V2" />,
  furniture: (
    <>
      <path {...P} d="M2.5 7.5 V12.5 H13.5 V7.5" />
      <path {...P} d="M4.5 9.5 V5 H11.5 V9.5 Z" />
      <path {...P} d="M3.5 12.5 V14 M12.5 12.5 V14" />
    </>
  ),
  el: <path {...P} d="M9.5 1.5 L4 9 H8 L6.8 14.5 L12 7 H8 Z" />,
  undo: <path {...P} d="M5.5 3.5 L2.5 6.5 L5.5 9.5 M2.8 6.5 H10 A3.5 3.5 0 0 1 10 13.5 H6.5" />,
  redo: <path {...P} d="M10.5 3.5 L13.5 6.5 L10.5 9.5 M13.2 6.5 H6 A3.5 3.5 0 0 0 6 13.5 H9.5" />,
  fit: <path {...P} d="M2.5 6 V2.5 H6 M10 2.5 H13.5 V6 M13.5 10 V13.5 H10 M6 13.5 H2.5 V10" />,
};

export function Icon({ name }: { name: Tool | 'undo' | 'redo' | 'fit' }) {
  return (
    <svg className="ico" viewBox="0 0 16 16" width={18} height={18} aria-hidden>
      {PATHS[name]}
    </svg>
  );
}
