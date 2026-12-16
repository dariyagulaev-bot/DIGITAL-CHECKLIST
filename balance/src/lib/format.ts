const nf0 = new Intl.NumberFormat('he-IL', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('he-IL', { maximumFractionDigits: 1 });

export const int = (n: number) => nf0.format(Math.round(n));
export const one = (n: number) => nf1.format(Math.round(n * 10) / 10);
export const kg = (n: number) => `${one(n)} ק״ג`;
export const ml = (n: number) => (n >= 1000 ? `${one(n / 1000)} ליטר` : `${int(n)} מ״ל`);
export const pct = (n: number) => `${int(n * 100)}%`;
