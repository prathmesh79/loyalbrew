const rupee = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2, minimumFractionDigits: 0 });
export const inr = (paise: number) => rupee.format((paise ?? 0) / 100);
export const toPaise = (rupees: string | number) => Math.round(Number(rupees || 0) * 100);

const fmt = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', ...options });
const dateTime = fmt({ day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const dateOnly = fmt({ day: 'numeric', month: 'short', year: 'numeric' });
export const when = (d?: string | Date | null) => (d ? dateTime.format(new Date(d)) : '—');
export const day = (d?: string | Date | null) => (d ? dateOnly.format(new Date(d)) : '—');
export const istToday = (offsetDays = 0) => new Date(Date.now() + 5.5 * 3600_000 - offsetDays * 86_400_000).toISOString().slice(0, 10);
export const label = (s: string) => s.replace(/[._]/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
