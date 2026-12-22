import { Resend } from "resend";
import type { Booking } from "./booking";
import { appUrl, requireSimulation } from "./config";
import { nightsBetween } from "./dates";
import { tx } from "./db";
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
 * Sends one confirmation per booking. The email row stays locked while the mail service answers, so
 * the same event delivered twice at once waits here and then finds the email done. If the server
 * stops halfway the row is not saved, and the next delivery sends the email.
 * A refusal from the mail service is recorded and never undoes the booking. Only a database problem
 * throws, which makes Stripe deliver the event again.
 */
export const sendConfirmation = (b: Booking) =>
  tx(async (db) => {
    const { subject, html } = confirmationEmail(b);
    const claim = await db.query(
      `insert into emails (booking_id, recipient, subject, html) values ($1, $2, $3, $4)
       on conflict (booking_id) do update set status = 'pending' where emails.status = 'pending'`,
      [b.id, b.guest_email, subject, html],
    );
    if (!claim.rowCount) return;
    let status = "simulated";
    let error: string | null = null;
    try {
      if (process.env.RESEND_API_KEY) {
        // Covers a stop after Resend accepted the email: Resend drops a repeat of this key for 24 hours.
        const r = await new Resend(process.env.RESEND_API_KEY).emails.send(
          { from: process.env.EMAIL_FROM || "onboarding@resend.dev", to: b.guest_email, subject, html },
          { idempotencyKey: `confirmation-${b.id}` },
        );
        if (r.error) throw new Error(r.error.message);
        status = "sent";
      } else requireSimulation("email", "RESEND_API_KEY");
    } catch (e) {
      status = "failed";
      error = String(e);
      console.error("confirmation email failed", b.id, e);
    }
    await db.query("update emails set status = $2, error = $3 where booking_id = $1", [b.id, status, error]);
  });
