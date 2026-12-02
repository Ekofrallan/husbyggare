// PDF-export (vektor, går att skriva ut i skala). Biblioteken laddas först när de behövs.
import type { Sheet } from './sheet';
import { sheetToSvg } from './svg';

/** Skapar PDF:en i minnet och returnerar den som Blob */
export async function renderPdf(sheets: Sheet[], title: string): Promise<Blob> {
  const [{ jsPDF }, { svg2pdf }] = await Promise.all([import('jspdf'), import('svg2pdf.js')]);
  const fmt = sheets[0].paper.toLowerCase() as 'a3' | 'a4';
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: fmt });
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-10000px;top:0;width:0;height:0;overflow:hidden';
  document.body.appendChild(host);
  try {
    for (let i = 0; i < sheets.length; i++) {
      if (i > 0) pdf.addPage(fmt, 'landscape');
      host.innerHTML = sheetToSvg(sheets[i]);
      await svg2pdf(host.querySelector('svg')!, pdf, { x: 0, y: 0, width: sheets[i].w, height: sheets[i].h });
    }
    pdf.setProperties({ title, creator: 'Husbyggare' });
    return pdf.output('blob');
  } finally {
    host.remove();
  }
}

export async function exportPdf(sheets: Sheet[], fileName: string) {
  const blob = await renderPdf(sheets, fileName);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${fileName}.pdf`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
