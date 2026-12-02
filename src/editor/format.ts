const m2 = new Intl.NumberFormat('sv-SE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const a1 = new Intl.NumberFormat('sv-SE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** mm → "4,20 m" */
export const formatM = (mm: number) => `${m2.format(mm / 1000)} m`;
/** m² → "12,4 m²" */
export const formatArea = (m: number) => `${a1.format(m)} m²`;
