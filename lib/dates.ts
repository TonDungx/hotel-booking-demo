const DAY = 86_400_000;

/** Today at the hotel, whatever timezone the server or guest is in. */
export const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh" });

export const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * DAY).toISOString().slice(0, 10);

export const nightsBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);

/** The year limits keep every week or stay counted from this date a valid date too. */
export const isDate = (v: unknown): v is string =>
  typeof v === "string" && /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v)) && addDays(v, 0) === v &&
  v >= "2000" && v < "2100";

export const MAX_NIGHTS = 30;

export const validStay = (checkIn: unknown, checkOut: unknown) => {
  if (!isDate(checkIn) || !isDate(checkOut)) return false;
  const n = nightsBetween(checkIn, checkOut);
  return n >= 1 && n <= MAX_NIGHTS && checkIn >= today() && checkIn <= addDays(today(), 365);
};

/** Reads ?in=&out=&guests= and falls back to tonight for two. "replaced" says a given value could not be used. */
export function readStay(q: Record<string, string | string[] | undefined>) {
  const guests = Number(q.guests);
  const ok = validStay(q.in, q.out);
  const guestsOk = Number.isInteger(guests) && guests >= 1 && guests <= 4;
  return {
    checkIn: ok ? (q.in as string) : today(),
    checkOut: ok ? (q.out as string) : addDays(today(), 1),
    guests: guestsOk ? guests : 2,
    replaced: (!ok && (q.in ?? q.out) !== undefined) || (!guestsOk && q.guests !== undefined),
  };
}
