import { Resend } from "resend";
import { getBooking, type Booking } from "./booking";
import { appUrl, requireSimulation } from "./config";
import { nightsBetween } from "./dates";
import { pool } from "./db";
import { fill, money, pick, showDate } from "./format";
import { getDict } from "./i18n";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

export function confirmationEmail(b: Booking) {
  const t = getDict(b.locale).email;
  const rows = [
    [t.room, `${pick(b, "name", b.locale)} ${b.number}`],
    [t.checkIn, `${showDate(b.check_in, b.locale)}, ${t.from} 14:00`],
    [t.checkOut, `${showDate(b.check_out, b.locale)}, ${t.before} 12:00`],
    [t.guests, String(b.guests)],
    [fill(t.total, { n: nightsBetween(b.check_in, b.check_out) }), money(b.total_vnd, b.locale)],
  ];
  const html = `<!doctype html><html lang="${b.locale}"><meta charset="utf-8"><body style="margin:0;padding:24px;background:#eaf0f1;color:#16352c;font:16px/1.6 Arial,sans-serif">
<div style="max-width:520px;margin:auto;background:#fff;padding:32px">
<p style="margin:0 0 24px;font-size:20px;font-weight:bold">Dốc Sương</p>
<h1 style="margin:0 0 12px;font-size:26px;line-height:1.25">${t.heading}</h1>
<p>${t.intro}</p>
<table style="width:100%;border-collapse:collapse">${rows
    .map(([k, v]) => `<tr><td style="padding:10px 12px 10px 0;border-top:1px solid #d5dfe0;color:#4b635c">${esc(k)}</td><td style="padding:10px 0;border-top:1px solid #d5dfe0;text-align:right">${esc(v)}</td></tr>`)
    .join("")}</table>
<p style="margin:24px 0"><a href="${appUrl}/${b.locale}/booking/${b.id}" style="color:#4a4fa8">${t.link}</a></p>
<p style="color:#4b635c;font-size:14px">${t.demo}</p>
</div></body></html>`;
  return { subject: fill(t.subject, { date: showDate(b.check_in, b.locale) }), html };
}

/**
 * Sends one confirmation per booking. Returns false when the email may still have to be sent, so the
 * webhook must not answer "done".
 * The claim is saved before the mail service is called, so no connection or lock is held meanwhile.
 * A claim older than 2 minutes, longer than the call may take, belongs to a server that stopped or
 * got no clear answer. The next delivery takes it over and repeats the stored email under the same
 * key, and Resend drops a repeat of a key for 24 hours.
 * retryFailed is for staff: it also takes over an email Resend refused, under a new key.
 * A booking that is no longer confirmed gets no email.
 */
export async function sendConfirmation(b: Booking, retryFailed = false): Promise<boolean> {
  const { subject, html } = confirmationEmail(b);
  const key = process.env.RESEND_API_KEY;
  let status = key ? "pending" : "simulated";
  let error: string | null = null;
  if (!key) {
    try {
      requireSimulation("email", "RESEND_API_KEY");
    } catch (e) {
      status = "failed";
      error = String(e);
      console.error("confirmation email failed", b.id, e);
    }
  }
  const { rows: [mail] } = await pool.query(
    `insert into emails as e (booking_id, recipient, subject, html, status, error)
     select id, $2, $3, $4, $5, $6 from bookings where id = $1 and status = 'confirmed' for share
     on conflict (booking_id) do update set status = excluded.status, error = excluded.error, claimed_at = now(),
         attempt = e.attempt + (e.status = 'failed')::int
       where (e.status = 'pending' and e.claimed_at < now() - interval '2 minutes') or (e.status = 'failed' and $7)
     returning recipient, subject, html, attempt`,
    [b.id, b.guest_email, subject, html, status, error, retryFailed],
  );
  if (!mail) {
    const now = await getBooking(b.id);
    return now?.status !== "confirmed" || (now.email_status ?? "pending") !== "pending";
  }
  if (!key) return true;

  try {
    const r = await new Resend(key).emails.send(
      { from: process.env.EMAIL_FROM || "onboarding@resend.dev", to: mail.recipient, subject: mail.subject, html: mail.html },
      { idempotencyKey: `confirmation-${b.id}${mail.attempt ? `-${mail.attempt}` : ""}`, signal: AbortSignal.timeout(15_000) },
    );
    if (r.error) {
      error = r.error.message;
      const code = r.error.statusCode ?? 0;
      // Only a plain refusal is final. After a timeout, a 5xx, or "busy" (409, 429) the email stays pending.
      if (code >= 400 && code < 500 && ![408, 409, 429].includes(code)) status = "failed";
    } else status = "sent";
  } catch (e) {
    error = String(e);
  }
  if (error) console.error("confirmation email", status, b.id, error);
  // A refund may have cancelled the email meanwhile. If it did go out, say so.
  const { rowCount } = await pool.query(
    "update emails set status = $2, error = $3 where booking_id = $1 and (status = 'pending' or (status = 'cancelled' and $2 = 'sent'))",
    [b.id, status, error],
  );
  return status !== "pending" || !rowCount;
}
