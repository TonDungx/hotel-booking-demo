import Link from "next/link";
import { ActionButton } from "@/components/ActionButton";
import { requireStaff } from "@/lib/admin";
import type { Booking } from "@/lib/booking";
import { asUser } from "@/lib/db";
import { fill, money, showDate } from "@/lib/format";
import { getDict } from "@/lib/i18n";

const statuses = ["hold", "confirmed", "refund_failed", "refunded", "expired", "cancelled"] as const;

export default async function Bookings({ params, searchParams }: PageProps<"/[locale]/admin/bookings">) {
  const { locale } = await params;
  const staff = await requireStaff(locale);
  const t = getDict(locale).admin;
  const query = await searchParams;
  const status = statuses.find((s) => s === String(query.status));

  // ponytail: newest 100, add paging when a demo hotel needs more
  const { rows } = await asUser(staff.userId, (db) =>
    db.query<Booking & { total: number; sample: boolean }>(
      `select *, count(*) over () as total from (
         select b.id, b.guest_email, b.check_in, b.check_out, b.total_vnd, r.number, e.status as email_status,
           b.payment_ref like 'sim_seed%' as sample,
           case when b.status = 'hold' and b.expires_at < now() then 'expired' else b.status end as status
         from bookings b join rooms r on r.id = b.room_id left join emails e on e.booking_id = b.id
       ) x where $1::text is null or status = $1 order by (status = 'refund_failed') desc, check_in desc, number limit 100`,
      [status ?? null],
    ),
  );

  return (
    <>
      <h1 className="subtitle">{t.bookings}</h1>
      <nav className="mt-4 flex flex-wrap gap-x-6">
        {[undefined, ...statuses].map((s) => (
          <Link key={s ?? "all"} href={`/${locale}/admin/bookings${s ? `?status=${s}` : ""}`} aria-current={s === status ? "page" : undefined}
            className="border-b-3 border-transparent py-2 hover:underline aria-[current=page]:border-hydrangea aria-[current=page]:font-semibold">
            {t.status[s ?? "all"]}
          </Link>
        ))}
      </nav>
      <p className="mt-4 text-sm text-moss">{rows.length ? fill(t.showing, { n: rows.length, total: rows[0].total }) : t.empty}</p>
      {rows.length > 0 && (
        <table className="mt-3 w-full bg-white text-sm max-md:block">
          <thead className="max-md:sr-only">
            <tr className="text-left">
              {[t.room, t.guest, t.dates, t.total, t.state, t.email].map((h) => <th key={h} className="p-3">{h}</th>)}
              {staff.role === "manager" && <th className="p-3"><span className="sr-only">{t.refund}</span></th>}
            </tr>
          </thead>
          <tbody className="max-md:block">
            {rows.map((b) => (
              <tr key={b.id} data-id={b.id} className="border-t border-line max-md:grid max-md:grid-cols-[3.5rem_1fr] max-md:p-3 md:*:p-3 max-md:[&>*:not(:first-child)]:col-start-2">
                <td className="font-semibold">{b.number}</td>
                <td className="wrap-anywhere max-md:row-start-1 md:min-w-48">{b.guest_email}</td>
                <td>{showDate(b.check_in, locale)} – {showDate(b.check_out, locale)}</td>
                <td className="tabular-nums">{money(b.total_vnd, locale)}</td>
                <td className="font-semibold md:whitespace-nowrap">{t.status[b.status]}</td>
                <td className="text-moss max-md:empty:hidden">
                  {b.email_status && t.emailStatus[b.email_status as keyof typeof t.emailStatus]}
                  {/* No email at all: the server stopped right after confirming. Sample stays never had one. */}
                  {b.status === "confirmed" && !b.sample && !b.email_status && t.emailStatus.missing}
                  {b.status === "confirmed" && !b.sample && [null, "failed", "pending"].includes(b.email_status) && (
                    <ActionButton url="/api/admin/email" id={b.id} label={t.resend} busy={t.resending} messages={t.resendResult} />
                  )}
                </td>
                {staff.role === "manager" && (
                  <td className="max-md:empty:hidden">
                    {(b.status === "confirmed" || b.status === "refund_failed") && (
                      <ActionButton url="/api/admin/refund" id={b.id} label={b.status === "confirmed" ? t.refund : t.refundAgain} busy={t.refunding} messages={t.refundResult}
                        confirm={fill(b.status === "confirmed" ? t.refundConfirm : t.refundAgainConfirm, { price: money(b.total_vnd, locale), guest: b.guest_email, number: b.number })} />
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

