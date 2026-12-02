import { useEffect, useState } from 'react';

/** Talfält som sparar när man trycker Enter eller lämnar fältet */
export function NumberField({
  label,
  value,
  unit,
  onCommit,
  min = 0,
  decimals = 0,
}: {
  label: string;
  value: number;
  unit: string;
  onCommit: (v: number) => void;
  min?: number;
  decimals?: number;
}) {
  const fmt = (v: number) => v.toFixed(decimals).replace('.', ',');
  const [text, setText] = useState(fmt(value));
  useEffect(() => setText(fmt(value)), [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const commit = () => {
    const v = parseFloat(text.replace(',', '.'));
    if (Number.isFinite(v) && v >= min && fmt(v) !== fmt(value)) onCommit(v);
    else setText(fmt(value));
  };
  return (
    <label className="field">
      <span>{label}</span>
      <span className="input-unit">
        <input
          value={text}
          inputMode="decimal"
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            if (e.key === 'Escape') {
              setText(fmt(value));
              (e.target as HTMLInputElement).blur();
            }
          }}
        />
        <em>{unit}</em>
      </span>
    </label>
  );
}

export function TextField({ label, value, onCommit }: { label: string; value: string; onCommit: (v: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <label className="field">
      <span>{label}</span>
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => text.trim() && text !== value ? onCommit(text.trim()) : setText(value)}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
    </label>
  );
}
