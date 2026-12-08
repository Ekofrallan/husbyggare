import { useMemo } from 'react';
import { computeConstruction, LAYER_ORDER, materialCsv } from '../construction';
import type { QtyLine } from '../construction/types';
import { useStore } from '../store';
import { waterRoute } from '../construction/plumbing';
import { CLIMATE, energySettings, FLOOR_HEATING, floorHeating, HEAT_SYSTEMS, VENT_SYSTEMS } from '../construction/ventilation';
import { sortedFloors } from '../model/levels';
import type { BasementSettings, EnergySettings } from '../model/types';
import { basementSettings } from '../construction/foundation';

const fmt = (n: number) => n.toLocaleString('sv-SE', { maximumFractionDigits: 1 });

/** Val för ventilation, uppvärmning och klimatort */
function VentOptions() {
  const house = useStore((s) => s.house);
  const e = energySettings(house);
  const set = (patch: EnergySettings) => useStore.getState().applyHouse((h) => ({ ...h, energy: { ...h.energy, ...patch } }));
  const sel = <T extends string>(label: string, value: T, options: { id: T; label: string }[], onChange: (v: T) => void) => (
    <label className="field">
      <span>{label}</span>
      <select
        value={value}
        onChange={(ev) => {
          ev.target.blur();
          onChange(ev.target.value as T);
        }}
      >
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <>
      {sel('Ventilation', e.vent, VENT_SYSTEMS, (vent) => set({ vent }))}
      <p className="note">{VENT_SYSTEMS.find((v) => v.id === e.vent)?.hint}</p>
      {sel('Uppvärmning', e.heat, HEAT_SYSTEMS, (heat) => set({ heat }))}
      {sel('Klimatort', e.ort, CLIMATE, (ort) => set({ ort }))}
      <h4>Värme per våning</h4>
      {sortedFloors(house).map((f) => (
        <div key={f.id}>
          {sel(f.name, floorHeating(f), FLOOR_HEATING, (heating) =>
            useStore.getState().applyHouse((h) => ({ ...h, floors: h.floors.map((x) => (x.id === f.id ? { ...x, heating } : x)) })),
          )}
        </div>
      ))}
    </>
  );
}

/** Val för källaren: väggar, isolering, grundvatten och schakt */
function BasementOptions() {
  const house = useStore((s) => s.house);
  const b = basementSettings(house);
  const set = (patch: BasementSettings) => useStore.getState().applyHouse((h) => ({ ...h, basement: { ...h.basement, ...patch } }));
  const sel = <T extends string | number>(label: string, value: T, options: [T, string][], onChange: (v: T) => void) => (
    <label className="field">
      <span>{label}</span>
      <select
        value={String(value)}
        onChange={(ev) => {
          ev.target.blur();
          const o = options.find(([v]) => String(v) === ev.target.value);
          if (o) onChange(o[0]);
        }}
      >
        {options.map(([v, l]) => (
          <option key={String(v)} value={String(v)}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <>
      <h4>Källaren</h4>
      {sel('Källarväggar', b.wall, [
        ['gjuten', 'Platsgjuten betong 200 mm'],
        ['element', 'Betongelement 200 mm (monteras med kran)'],
        ['leca', 'Lättklinkerblock 250 mm (muras)'],
      ], (wall) => set({ wall }))}
      {sel('Utvändig isolering', b.insulation, [
        [100, '100 mm XPS'],
        [150, '150 mm XPS'],
        [200, '200 mm XPS'],
      ], (insulation) => set({ insulation }))}
      {sel('Grundvatten på tomten', b.water, [
        ['lagt', 'Lågt – under källargolvet'],
        ['hogt', 'Högt – vattentät källare och pumpbrunn'],
      ], (water) => set({ water }))}
      {sel('Schakt', b.dig, [
        ['slant', 'Med slänter (kräver plats runt huset)'],
        ['spont', 'Med spont (raka väggar, trång tomt)'],
      ], (dig) => set({ dig }))}
    </>
  );
}

/** Val för vatten och avlopp */
function VaOptions() {
  const house = useStore((s) => s.house);
  const route = waterRoute(house);
  return (
    <label className="field">
      <span>Vattenrör på bottenvåningen</span>
      <select
        value={route}
        onChange={(e) => {
          e.target.blur();
          const water = e.target.value as 'platta' | 'tak';
          useStore.getState().applyHouse((h) => ({ ...h, va: { ...h.va, water } }));
        }}
      >
        <option value="platta">I plattan (rör-i-rör i skyddsrör)</option>
        <option value="tak">I taket och ner i väggarna</option>
      </select>
    </label>
  );
}

/** Panelen i byggdelsläget: varje lager med arbetsordning, råd och materiallista */
export function BuildPanel() {
  const house = useStore((s) => s.house);
  const enabled = useStore((s) => s.show);
  const toggle = useStore((s) => s.toggleShow);
  const layers = useMemo(() => computeConstruction(house), [house]);

  const download = () => {
    const csv = materialCsv(layers, house.name);
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${house.name.replace(/[\\/:*?"<>|]/g, '') || 'hus'} – materiallista.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <section className="build">
      <h3>Så byggs huset</h3>
      <p className="note">
        Byggdelarna räknas fram ur ritningen. Mängderna är uppskattningar för att förstå och planera – konstruktör och
        leverantörer tar fram de exakta.
      </p>
      {LAYER_ORDER.map((id, i) => {
        const L = layers[id];
        const warns = L.notes.filter((n) => n.level === 'warn').length;
        const groups = new Map<string, QtyLine[]>();
        for (const q of L.qty) groups.set(q.group, [...(groups.get(q.group) ?? []), q]);
        return (
          <details key={id} className="layer" open={i === 0}>
            <summary>
              <input type="checkbox" checked={enabled[id]} onChange={() => toggle(id)} onClick={(e) => e.stopPropagation()} title="Visa i 3D" />
              <span className="layer-title">
                <b>{L.title}</b>
                {warns > 0 && <em className="badge">{warns} att kontrollera</em>}
                <small>{L.summary}</small>
              </span>
            </summary>
            {id === 'grund' && house.floors.some((f) => f.level < 0) && <BasementOptions />}
            {id === 'va' && <VaOptions />}
            {id === 'vent' && <VentOptions />}
            {L.notes.map((n, k) => (
              <p key={k} className={n.level === 'warn' ? 'warn' : 'tip'}>
                {n.text}
              </p>
            ))}
            {L.steps.length > 0 && (
              <>
                <h4>Arbetsordning</h4>
                <ol className="steps">
                  {L.steps.map((s, k) => (
                    <li key={k}>{s}</li>
                  ))}
                </ol>
              </>
            )}
            {groups.size > 0 && (
              <>
                <h4>Material</h4>
                <table className="qty">
                  <tbody>
                    {[...groups.entries()].map(([g, rows]) => (
                      <GroupRows key={g} group={g} rows={rows} />
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </details>
        );
      })}
      <button className="primary wide" onClick={download}>
        Ladda ner materiallista (Excel)
      </button>
    </section>
  );
}

function GroupRows({ group, rows }: { group: string; rows: QtyLine[] }) {
  return (
    <>
      <tr className="grp">
        <td colSpan={2}>{group}</td>
      </tr>
      {rows.map((q, i) => (
        <tr key={i} title={q.note}>
          <td>
            {q.item}
            {q.note && <small>{q.note}</small>}
          </td>
          <td className="num">
            {fmt(q.qty)} {q.unit}
          </td>
        </tr>
      ))}
    </>
  );
}
