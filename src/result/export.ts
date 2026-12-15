// Export av resultatet: materiallista med priser som CSV (Excel) och en utskriftsvänlig sammanställning
// (skrivs ut eller sparas som PDF via webbläsarens utskriftsdialog).
import type { House } from '../model/types';
import { CHECK_PHASES, checklistFor, type Warning } from './checks';
import { kr, krRound, type CostSummary } from './prices';
import { fmtDate, weekDate, type Phase } from './schedule';
import type { Budget } from './budget';
import { kalp, KALP_DEFAULTS } from './kalp';

/** Bankens kalkyl "kvar att leva på" för utskriften (bara om lönerna är ifyllda) */
function kalpHtml(b: Budget, house: House): string {
  const s = house.budget?.kalp;
  if (!s) return '';
  const k = kalp(b, s);
  if (!k.gross.some((g) => g > 0) && !k.netOwn.some(Boolean)) return '';
  const D = KALP_DEFAULTS;
  const p = (n: number) => String(n).replace('.', ',');
  const hh = [`${k.adults} vuxn${k.adults > 1 ? 'a' : ''}`, k.children ? `${k.children} barn` : '', `${k.cars} bil${k.cars === 1 ? '' : 'ar'}`].filter(Boolean).join(', ');
  const max = Math.min(k.maxKalp, k.maxDti);
  return `<h3>Räcker pengarna? Bankens kalkyl</h3>
<p>Hushåll: ${hh}. Lön före skatt: ${k.gross.map((g) => kr(g)).join(' + ')} per månad. Kalkylränta ${p(k.stress)} %, kommunalskatt ${p(k.tax)} %.</p>
<table><tr><th>Per månad</th><th class="n">Belopp</th></tr>
<tr><td>Inkomster efter skatt${k.netOwn.some(Boolean) ? '' : ' <small>(uppskattad skatt 2026)</small>'}</td><td class="n">${kr(k.income - k.benefit)}</td></tr>
${k.benefit ? `<tr><td>Barnbidrag</td><td class="n">${kr(k.benefit)}</td></tr>` : ''}
<tr><td>Levnadskostnader${k.livingOwn ? '' : ' <small>(schablon)</small>'}</td><td class="n">−${kr(k.living)}</td></tr>
<tr><td>Ränta med ${p(k.stress)} %, efter ränteavdrag</td><td class="n">−${kr(k.interest - k.deduction)}</td></tr>
<tr><td>Amortering</td><td class="n">−${kr(k.amort)}</td></tr>
<tr><td>Drift av huset <small>(utan hushållsel och vatten)</small></td><td class="n">−${kr(k.drift)}</td></tr>
${k.other ? `<tr><td>Andra lån</td><td class="n">−${kr(k.other)}</td></tr>` : ''}
<tr class="tot"><td>Kvar att leva på</td><td class="n${k.left < 0 ? ' warn' : ''}">${kr(k.left)}</td></tr></table>
<p>Skuldkvot ${k.dti ? k.dti.toFixed(1).replace('.', ',') + ' gånger' : '–'}${k.dti > D.maxDti ? ` <span class="warn">(över ${p(D.maxDti)})</span>` : ''} · största lån som kalkylen klarar ${krRound(k.maxKalp)}${k.gross.some((g) => g > 0) ? ` · med skuldkvot ${p(D.maxDti)}: ${krRound(k.maxDti)}` : ''} · bolånet som behövs <span class="${k.loan > max ? 'warn' : ''}">${krRound(k.loan)}</span></p>
<p class="note">${k.left >= 0 ? 'Kalkylen går ihop även med högre ränta.' : '<span class="warn">Kalkylen går inte ihop med kalkylräntan.</span>'} Uppskattning – varje bank har egna schabloner och egen kalkylränta (ofta 6–8 %).</p>`;
}

/** Budget och månadskostnad för utskriften */
function budgetHtml(b: Budget, house: House): string {
  const pct = (n: number) => n.toFixed(1).replace('.', ',') + ' %';
  return `<h2>Budget och månadskostnad</h2>
<table><tr><th>Engångskostnad</th><th class="n">Belopp</th></tr>
${b.items.filter((i) => !i.off).map((i) => `<tr><td>${esc(i.label)}</td><td class="n">${kr(i.amount)}</td></tr>`).join('')}
<tr class="tot"><td>Hela budgeten</td><td class="n">${kr(b.total)}</td></tr></table>
<p>Kontantinsats ${kr(b.cash)} · bolån ${kr(b.loan)} (${pct(b.ltv * 100)} av värdet) · ränta ${b.rate.toString().replace('.', ',')} % · amortering ${b.amortPct} % per år</p>
<table><tr><th>Per månad</th><th class="n">Belopp</th></tr>
<tr><td>Ränta</td><td class="n">${kr(b.interest)}</td></tr>
<tr><td>Ränteavdrag</td><td class="n">−${kr(b.deduction)}</td></tr>
<tr><td>Amortering</td><td class="n">${kr(b.amort)}</td></tr>
${b.run.map((r) => `<tr><td>${esc(r.label)}</td><td class="n">${kr(r.year / 12)}</td></tr>`).join('')}
<tr class="tot"><td>Totalt per månad (utan amortering ${kr(b.monthNoAmort)})</td><td class="n">${kr(b.month)}</td></tr></table>
<p class="note">Förslagen är ungefärliga belopp för 2026. Regler från 1 april 2026: högst 90 % bolån, amortering 2 % över 70 % belåning och 1 % över 50 %.</p>
${kalpHtml(b, house)}`;
}

const csvCell = (v: string | number) => {
  const s = typeof v === 'number' ? String(Math.round(v * 100) / 100).replace('.', ',') : v;
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Materiallista med à-priser och summor som CSV (semikolon + decimalkomma, öppnas direkt i svensk Excel) */
export function resultCsv(house: House, cost: CostSummary): string {
  const rows: (string | number)[][] = [
    ['Del', 'Grupp', 'Material', 'Mängd', 'Enhet', 'À-pris material (kr)', 'À-pris arbete (kr)', 'Material (kr)', 'Arbete (kr)', 'Summa (kr)', 'Kommentar'],
  ];
  for (const r of cost.rows)
    rows.push([r.line.sectionTitle, r.line.group, r.line.item, r.line.qty, r.line.unit, r.price.mat, r.price.arb, r.mat, r.arb, r.sum, [r.line.note, r.price.own ? 'eget pris' : r.price.known ? '' : 'pris saknas'].filter(Boolean).join(' · ')]);
  for (const x of cost.extra) rows.push(['Egna rader', '', x.name, 1, 'st', '', '', '', '', x.amount, 'eget belopp']);
  rows.push([]);
  rows.push(['Summa', '', '', '', '', '', '', cost.mat, cost.arb, cost.total, '']);
  rows.push([`Osäkerhetsmarginal ± ${cost.margin} %`, '', '', '', '', '', '', '', '', `${Math.round(cost.low)} – ${Math.round(cost.high)}`, '']);
  return (
    `﻿Materiallista och kostnadskalkyl – ${house.name}\n` +
    `Uppskattning med ungefärliga priser 2026 inkl. moms – kontrollera med leverantörer, konstruktör och offerter\n\n` +
    rows.map((r) => r.map(csvCell).join(';')).join('\n')
  );
}

export function downloadText(text: string, fileName: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const num = (n: number) => n.toLocaleString('sv-SE', { maximumFractionDigits: 1 });

/** Hela resultatet som en HTML-sida för utskrift */
export function resultHtml(house: House, cost: CostSummary, phases: Phase[], warnings: Warning[], bud?: Budget): string {
  const date = new Date().toISOString().slice(0, 10);
  const sections = new Map<string, typeof cost.rows>();
  for (const r of cost.rows) sections.set(r.line.sectionTitle, [...(sections.get(r.line.sectionTitle) ?? []), r]);
  const noLabor = !!house.cost?.noLabor;
  const total = phases.at(-1) ? phases.at(-1)!.start + phases.at(-1)!.weeks : 0;
  const checks = checklistFor(house);
  return `<!DOCTYPE html><html lang="sv"><head><meta charset="utf-8"><title>${esc(house.name)} – resultat</title>
<style>
  body { font: 10pt system-ui, sans-serif; color: #222; margin: 0; }
  h1 { font-size: 18pt; margin: 0 0 2mm; } h2 { font-size: 13pt; margin: 8mm 0 2mm; border-bottom: 1px solid #999; page-break-after: avoid; }
  h3 { font-size: 10.5pt; margin: 4mm 0 1mm; }
  table { width: 100%; border-collapse: collapse; } td, th { padding: 1mm 1.5mm; border-bottom: 1px solid #ddd; vertical-align: top; text-align: left; }
  th { background: #f0ede6; } .n { text-align: right; white-space: nowrap; } tr { page-break-inside: avoid; }
  .tot td { font-weight: 700; border-top: 2px solid #444; } small { color: #666; } .warn { color: #8a3b12; }
  .bar { position: relative; height: 4mm; background: #f3f1ec; } .bar i { position: absolute; top: 0; bottom: 0; background: #5b8bd8; } .bar i.pre { background: #b9b2a3; }
  .note { color: #555; font-size: 9pt; } @page { size: A4; margin: 14mm; } .box { display: inline-block; width: 3mm; height: 3mm; border: 1px solid #444; margin-right: 2mm; }
</style></head><body>
<h1>${esc(house.name)} – materiallista, kalkyl och plan</h1>
<p class="note">Utskrivet ${date} från Husbyggare. Alla mängder, priser och tider är uppskattningar räknade ur ritningen (priser 2026 inkl. moms) – kontrollera med konstruktör, leverantörer och offerter.</p>

<h2>Kostnadskalkyl</h2>
<table><tr><th>Del</th><th class="n">Material</th><th class="n">Arbete</th><th class="n">Summa</th></tr>
${cost.bySection.map((s) => `<tr><td>${esc(s.title)}</td><td class="n">${kr(s.mat)}</td><td class="n">${kr(s.arb)}</td><td class="n">${kr(s.sum)}</td></tr>`).join('')}
<tr class="tot"><td>Totalt</td><td class="n">${kr(cost.mat)}</td><td class="n">${kr(cost.arb)}</td><td class="n">${kr(cost.total)}</td></tr></table>
<p><b>Troligt spann (± ${cost.margin} %): ${krRound(cost.low)} – ${krRound(cost.high)}</b>${noLabor ? ' · arbetskostnad ej medräknad (egen insats)' : ''}${cost.unknown ? ` · ${cost.unknown} rader saknar pris` : ''}</p>

${bud ? budgetHtml(bud, house) : ''}
<h2>Byggordning och tidslinje</h2>
<table>${phases
    .map(
      (p) => `<tr><td style="width:38%"><b>${esc(p.name)}</b>${p.own ? ' <small>(egen insats)</small>' : ''}<br><small>${house.schedule?.start ? `${fmtDate(weekDate(house.schedule.start, p.start))} – ${fmtDate(weekDate(house.schedule.start, p.start + p.weeks))}. ` : ''}${esc(p.detail)}</small></td><td class="n">${num(p.weeks)} v</td>
<td style="width:40%"><div class="bar"><i class="${p.pre ? 'pre' : ''}" style="left:${(p.start / total) * 100}%;width:${(p.weeks / total) * 100}%"></i></div></td></tr>`,
    )
    .join('')}</table>

<h2>Att kontrollera</h2>
${warnings.length ? `<ul>${warnings.map((w) => `<li class="${w.level === 'warn' ? 'warn' : ''}"><b>${esc(w.source)}:</b> ${esc(w.text)}</li>`).join('')}</ul>` : '<p>Inga varningar.</p>'}

<h2>Checklista</h2>
${CHECK_PHASES.map(
  (ph) => `<h3>${esc(ph.title)}</h3>${checks
    .filter((c) => c.phase === ph.id)
    .map((c) => `<div><span class="box">${house.checklist?.[c.id] ? '✓' : ''}</span>${esc(c.text)}${c.hint ? ` <small>– ${esc(c.hint)}</small>` : ''}</div>`)
    .join('')}`,
).join('')}

<h2>Materiallista med priser</h2>
${[...sections.entries()]
  .map(
    ([title, rows]) => `<h3>${esc(title)}</h3><table><tr><th>Material</th><th class="n">Mängd</th><th class="n">À-pris mtrl/arb</th><th class="n">Summa</th></tr>
${rows
  .map(
    (r) => `<tr><td>${esc(r.line.item)}${r.line.note ? `<br><small>${esc(r.line.note)}</small>` : ''}</td><td class="n">${num(r.line.qty)} ${r.line.unit}</td>
<td class="n">${num(r.price.mat)} / ${num(r.price.arb)}</td><td class="n">${kr(r.sum)}</td></tr>`,
  )
  .join('')}</table>`,
  )
  .join('')}
</body></html>`;
}

/** Skriver ut HTML-sidan via en dold ram (där kan man välja "Spara som PDF") */
export function printHtml(html: string) {
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  doc.open();
  doc.write(html);
  doc.close();
  setTimeout(() => {
    frame.contentWindow!.focus();
    frame.contentWindow!.print();
    setTimeout(() => frame.remove(), 60000);
  }, 300);
}
