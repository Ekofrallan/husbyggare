import type { House } from '../model/types';
import { houseWithStairOpenings } from '../model/stairpass';
import { addBalconyParts } from './balcony';
import { buildFoundation } from './foundation';
import { buildFraming } from './framing';
import { buildJoists, buildRoofLayer } from './joistsRoof';
import { buildPlumbing } from './plumbing';
import { buildElectrical } from './electrical';
import { buildVentilation } from './ventilation';
import type { LayerId, LayerResult, QtyLine } from './types';

/** All flyttbar teknik i huset (fördelarskåp, elcentral, aggregat, värmepump …) */
const eqCache = new WeakMap<House, import('./equipment').Equip[]>();
export function equipmentOf(house0: House) {
  const hit = eqCache.get(house0);
  if (hit) return hit;
  const house = houseWithStairOpenings(house0);
  const list = [...(buildPlumbing(house).equipment ?? []), ...(buildElectrical(house).equipment ?? []), ...(buildVentilation(house).equipment ?? [])];
  eqCache.set(house0, list);
  return list;
}

export const LAYER_ORDER: LayerId[] = ['grund', 'stomme', 'bjalklag', 'tak', 'va', 'el', 'vent'];

/** Räknar fram alla byggdelslager ur husmodellen */
export function computeConstruction(house0: House): Record<LayerId, LayerResult> {
  // Trappor som kommer upp genom väggar ger automatiska öppningar (räknas fram, sparas inte)
  const house = houseWithStairOpenings(house0);
  const grund = buildFoundation(house);
  const bjalklag = buildJoists(house);
  addBalconyParts(house, grund, bjalklag);
  return {
    grund,
    stomme: buildFraming(house),
    bjalklag,
    tak: buildRoofLayer(house),
    va: buildPlumbing(house),
    el: buildElectrical(house),
    vent: buildVentilation(house),
  };
}

const csvCell = (v: string | number) => {
  const s = typeof v === 'number' ? String(v).replace('.', ',') : v;
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Materiallista som CSV (semikolon + decimalkomma, öppnas direkt i svensk Excel) */
export function materialCsv(layers: Record<LayerId, LayerResult>, houseName: string): string {
  const rows: (string | number)[][] = [['Del', 'Grupp', 'Material', 'Mängd', 'Enhet', 'Kommentar']];
  for (const id of LAYER_ORDER) for (const q of layers[id].qty) rows.push([layers[id].title, q.group, q.item, q.qty, q.unit, q.note ?? '']);
  return `﻿Materiallista – ${houseName}\nUppskattning – kontrollera med leverantör och konstruktör\n\n` + rows.map((r) => r.map(csvCell).join(';')).join('\n');
}

export type { QtyLine };
