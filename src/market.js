// US equity calendar used to judge whether a frozen Chainlink NAV feed is *expected* to be frozen.
// Coinbase tokenized-stock feeds run 24/5 (Sun 20:00 ET -> Fri 20:00 ET), hold the last value on
// weekends/holidays, and must update at least every 24h (heartbeat) or on a 0.5% move while open.
// Source for holidays/early closes: NYSE holidays & trading hours calendar (nyse.com/markets/hours-calendars).
export const NYSE_HOLIDAYS = new Set([
  '2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25', '2026-06-19',
  '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25',
  '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31', '2027-06-18',
  '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24',
]);
export const NYSE_EARLY_CLOSE = new Set(['2026-11-27', '2026-12-24', '2027-11-26']);

export const HEARTBEAT_S = 24 * 3600;
export const DEVIATION = 0.005;

// Convert a UTC epoch-second into New York wall-clock parts (handles DST via Intl).
const fmt = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', minute: '2-digit',
});
export function nyParts(epochS) {
  const p = Object.fromEntries(fmt.formatToParts(new Date(epochS * 1000)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, weekday: p.weekday, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

// Is the 24/5 feed window open at this instant?
export function feedWindowOpen(epochS) {
  const { date, weekday, minutes } = nyParts(epochS);
  if (NYSE_HOLIDAYS.has(date)) return false;
  if (weekday === 'Sat') return false;
  if (weekday === 'Sun') return minutes >= 20 * 60;
  if (weekday === 'Fri') return minutes < 20 * 60;
  return true;
}

// Regular cash session 09:30-16:00 ET (13:00 on early-close days).
export function regularSessionOpen(epochS) {
  const { date, weekday, minutes } = nyParts(epochS);
  if (weekday === 'Sat' || weekday === 'Sun' || NYSE_HOLIDAYS.has(date)) return false;
  const close = NYSE_EARLY_CLOSE.has(date) ? 13 * 60 : 16 * 60;
  return minutes >= 9 * 60 + 30 && minutes < close;
}

// Seconds the feed window was open between t0 and t1 (5-minute resolution: fine for a 24h heartbeat).
export function openSecondsBetween(t0, t1, step = 300) {
  if (t1 <= t0) return 0;
  let s = 0;
  for (let t = t0; t < t1; t += step) if (feedWindowOpen(t)) s += Math.min(step, t1 - t);
  return s;
}

export function marketState(nowS) {
  const { date } = nyParts(nowS);
  return {
    nyDate: date,
    feedWindowOpen: feedWindowOpen(nowS),
    regularSessionOpen: regularSessionOpen(nowS),
    holiday: NYSE_HOLIDAYS.has(date),
    earlyClose: NYSE_EARLY_CLOSE.has(date),
  };
}
