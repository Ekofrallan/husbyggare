import { isHouse } from '../store';
import type { House } from '../model/types';

export function saveHouseToFile(house: House) {
  const blob = new Blob([JSON.stringify(house, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${house.name.replace(/[\\/:*?"<>|]/g, '') || 'hus'}.hus.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function readHouseFile(file: File): Promise<House> {
  const text = await file.text();
  const data = JSON.parse(text);
  if (!isHouse(data)) throw new Error('Filen är inte en giltig husfil.');
  return data;
}
