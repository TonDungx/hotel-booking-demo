import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Countdown, Poll } from "@/components/Countdown";
import { getBooking } from "@/lib/booking";
import { usesStripe } from "@/lib/config";
import { nightsBetween } from "@/lib/dates";
import { fill, money, pick, showDate } from "@/lib/format";
import { getDict } from "@/lib/i18n";

export async function generateMetadata({ params }: PageProps<"/[locale]/booking/[id]">): Promise<Metadata> {
  return { title: getDict((await params).locale).booking.title, robots: { index: false } };
}

// Reads the status only. Opening this page, with or without ?paid=1, never confirms anything.
export default async function BookingPage({ params, searchParams }: PageProps<"/[locale]/booking/[id]">) {
  const { locale, id } = await params;
  const b = await getBooking(id);
  if (!b) notFound();
  const t = getDict(locale);
  const paid = (await searchParams).paid === "1";
  const status = b.status === "hold" && b.expires_at < new Date() ? "expired" : b.status;
  const price = money(b.total_vnd, locale);
  const email = b.email_status && b.email_status !== "cancelled";
  const over = status === "expired" || status === "cancelled" || status === "refunded" || status === "refund_failed";

  return (
    <div className="wrap grid gap-x-16 gap-y-10 pt-12 lg:grid-cols-[1.1fr_1fr]" data-status={status}>
      <div>
        <h1 className="title">{t.booking[status]}</h1>
        <p className="mt-4 max-w-[52ch] text-lg">
          {status === "hold" && paid ? t.booking.checking : fill(t.booking[`${status}Text`], { number: b.number, price })}
        </p>
        {status === "hold" && <Countdown until={b.expires_at.toISOString()} label={t.booking.remaining} />}
        {status === "hold" && !paid && b.checkout_url && (
          <a href={b.checkout_url} className="btn mt-6">{fill(t.booking.pay, { price })}</a>
        )}
        {/* A payment made in the last seconds can arrive after the hold ran out. */}
        {status === "expired" && <Poll every={10_000} />}
        {/* The booking is confirmed a moment before its email is written. */}
        {status === "confirmed" && !b.email_status && <Poll every={5000} />}
        {(over || email) && (
          <div className="mt-6 flex flex-wrap gap-3">
            {over && <Link href={`/${locale}/rooms`} className="btn">{t.booking.again}</Link>}
            {email && (
              <Link href={`/${locale}/booking/${b.id}/email`} className={`btn ${over ? "btn-quiet" : ""}`}>{t.booking.viewEmail}</Link>
            )}
          </div>
        )}
        {!usesStripe() && (
          <p className="notice mt-8 max-w-[60ch]"><strong>{t.simulated.label}.</strong> {t.simulated.payment}</p>
        )}
      </div>
      <dl className="self-start rounded-lg bg-white px-5 py-2 sm:px-7">
        {[
          [t.booking.room, `${pick(b, "name", locale)} ${b.number}`],
          [t.stay.checkIn, `${showDate(b.check_in, locale)}, ${t.booking.from}\u00a014:00`],
          [t.stay.checkOut, `${showDate(b.check_out, locale)}, ${t.booking.before}\u00a012:00`],
          [t.stay.guests, b.guests],
          ["Email", b.guest_email],
          [fill(t.book.total, { n: nightsBetween(b.check_in, b.check_out) }), price],
          [t.booking.code, b.id.slice(0, 8).toUpperCase()],
        ].map(([k, v]) => (
          <div key={k} className="flex justify-between gap-6 border-line py-3.5 not-first:border-t">
            <dt className="shrink-0 text-moss">{k}</dt>
            <dd className="min-w-0 text-right font-semibold wrap-anywhere">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
