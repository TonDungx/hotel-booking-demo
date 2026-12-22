import Link from "next/link";
import { requireStaff } from "@/lib/admin";
import { addDays, isDate, today } from "@/lib/dates";
import { asUser } from "@/lib/db";
import { fill } from "@/lib/format";
import { getDict } from "@/lib/i18n";

type Row = { number: string; name: string; stays: { id: string; guest: string; status: string; check_in: string; check_out: string }[] };

const weekday = (d: string) => (new Date(d).getUTCDay() + 6) % 7; // Monday = 0
const daysFrom = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

export default async function Calendar({ params, searchParams }: PageProps<"/[locale]/admin">) {
  const { locale } = await params;
  const staff = await requireStaff(locale);
  const t = getDict(locale).admin;
  const q = (await searchParams).week;
  const picked = isDate(q) ? q : today();
  const start = addDays(picked, -weekday(picked));
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const end = addDays(start, 7);

  const { rows } = await asUser(staff.userId, (db) =>
    db.query<Row>(
      `select r.number, t.name_${locale === "en" ? "en" : "vi"} as name,
         coalesce(json_agg(json_build_object('id', b.id, 'guest', b.guest_email, 'status', b.status,
           'check_in', b.check_in, 'check_out', b.check_out)) filter (where b.id is not null), '[]') as stays
       from rooms r join room_types t on t.id = r.type_id
       left join bookings b on b.room_id = r.id and daterange(b.check_in, b.check_out) && daterange($1, $2)
         and (b.status = 'confirmed' or (b.status = 'hold' and b.expires_at >= now()))
       group by r.id, t.id order by r.number`,
      [start, end],
    ),
  );
  const short = (d: string) =>
    new Date(d).toLocaleDateString(locale === "vi" ? "vi-VN" : "en-GB", { day: "numeric", month: "numeric", timeZone: "UTC" });
  const dow = (d: string) => new Date(d).toLocaleDateString(locale === "vi" ? "vi-VN" : "en-GB", { weekday: "short", timeZone: "UTC" });
  const cols = "grid grid-cols-[8.75rem_repeat(7,minmax(5.5rem,1fr))]";
  const week = (d: string) => `/${locale}/admin?week=${d}`;

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="subtitle">{fill(t.week, { from: short(start), to: short(addDays(end, -1)) })}</h1>
        <nav className="flex flex-wrap gap-2 text-sm">
          <Link className="btn btn-quiet px-4" href={week(addDays(start, -7))}>{t.previous}</Link>
          <Link className="btn btn-quiet px-4" href={`/${locale}/admin`}>{t.thisWeek}</Link>
          <Link className="btn btn-quiet px-4" href={week(end)}>{t.next}</Link>
        </nav>
      </div>

      <div className="mt-6 overflow-x-auto bg-white text-sm" role="region" aria-label={t.scroll} tabIndex={0}>
        <div className="min-w-[46rem]">
          <div className={`${cols} border-b border-line`}>
            <div className="sticky left-0 z-10 bg-white p-2 font-semibold">{t.room}</div>
            {days.map((d) => (
              <div key={d} className={`border-l border-line p-2 ${d === today() ? "bg-hydrangea text-white" : ""}`}>
                <div className="font-semibold">{dow(d)} {short(d)}</div>
                <div className={d === today() ? "" : "text-moss"}>
                  {rows.filter((r) => r.stays.some((s) => s.check_in <= d && s.check_out > d)).length}/{rows.length}
                </div>
              </div>
            ))}
          </div>
          {rows.map((r) => (
            <div key={r.number} className={`${cols} border-b border-line`} data-testid={`row-${r.number}`}>
              <div className="sticky left-0 z-10 row-start-1 bg-white px-2 py-1 leading-tight">
                <div className="font-semibold">{r.number}</div>
                <div className="truncate text-xs text-moss">{r.name}</div>
              </div>
              {days.map((d, i) => <div key={d} className="row-start-1 border-l border-line" style={{ gridColumn: i + 2 }} />)}
              {r.stays.map((s) => {
                const from = Math.max(0, daysFrom(start, s.check_in));
                const to = Math.min(7, daysFrom(start, s.check_out));
                return (
                  <div
                    key={s.id} title={`${s.guest}, ${short(s.check_in)} – ${short(s.check_out)}`}
                    className={`row-start-1 mx-1 my-1.5 min-w-0 truncate rounded-sm px-2 py-1.5 ${s.status === "hold" ? "bg-brass text-pine" : "bg-pine text-white"}`}
                    style={{ gridColumn: `${from + 2} / ${to + 2}` }}
                  >
                    {s.status === "hold" ? `${t.held}: ` : ""}{s.guest}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
