import { isHouse } from '../store';
import type { House } from '../model/types';

/** Bilder som ligger på servern bakas in i filen, så att den fungerar på en dator utan servern */
async function inlineImages(house: House): Promise<House> {
  const mats = house.materials ?? [];
  if (!mats.some((m) => !m.dataUrl.startsWith('data:'))) return house;
  const toData = async (url: string) => {
    try {
      const blob = await (await fetch(url)).blob();
      return await new Promise<string>((ok, fail) => {
        const r = new FileReader();
        r.onload = () => ok(String(r.result));
        r.onerror = fail;
        r.readAsDataURL(blob);
      });
    } catch {
      return url;
    }
  };
  return { ...house, materials: await Promise.all(mats.map(async (m) => (m.dataUrl.startsWith('data:') ? m : { ...m, dataUrl: await toData(m.dataUrl) }))) };
}

export async function saveHouseToFile(house0: House) {
  const house = await inlineImages(house0);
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
