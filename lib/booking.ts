import { createHash, createHmac } from "node:crypto";
import type { Locale } from "./i18n";
import { validStay } from "./dates";
import { pool, tx } from "./db";
import { sendConfirmation } from "./email";
import { createCheckout, isRefundBusy, isRefunded, isRefundRefused, refundPayment } from "./payments";

export type RoomType = {
  id: number; slug: string; name_vi: string; name_en: string; max_guests: number; price_vnd: number;
  description_vi: string; description_en: string; beds_vi: string; beds_en: string; size_m2: number; image: string;
};
export type Booking = {
  id: string; guest_email: string; check_in: string; check_out: string; total_vnd: number;
  status: "hold" | "confirmed" | "expired" | "cancelled" | "refunded" | "refund_failed"; expires_at: Date; created_at: Date;
  guests: number; locale: Locale; checkout_url: string | null; payment_ref: string | null;
  number: string; slug: string; name_vi: string; name_en: string; email_status: string | null;
};
export type BoardRoom = { number: string; slug: string; free: boolean };

export class BookingError extends Error {
  constructor(public code: "INVALID" | "SOLD_OUT" | "TOO_MANY") {
    super(code);
  }
}

/** Anything else would make PostgreSQL throw on the uuid column. */
export const isUuid = (v: unknown): v is string =>
  typeof v === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v);

export const listTypes = async () =>
  (await pool.query<RoomType>("select * from room_types order by price_vnd")).rows;

export const getType = async (slug: string) =>
  /^[a-z-]+$/.test(slug)
    ? (await pool.query<RoomType>("select * from room_types where slug = $1", [slug])).rows[0]
    : undefined;

/** Every room and whether it is free for the whole stay. */
export const roomBoard = async (checkIn: string, checkOut: string) =>
  (
    await pool.query<BoardRoom>(
      `select r.number, t.slug, not exists (
         select from bookings b where b.room_id = r.id
          and daterange(b.check_in, b.check_out) && daterange($1, $2)
          and (b.status = 'confirmed' or (b.status = 'hold' and b.expires_at >= now()))
       ) as free
       from rooms r join room_types t on t.id = r.type_id order by r.number`,
      [checkIn, checkOut],
    )
  ).rows;

export const getBooking = async (id: string) => {
  if (!isUuid(id)) return undefined;
  return (
    await pool.query<Booking>(
      `select b.*, r.number, t.slug, t.name_vi, t.name_en, e.status as email_status
         from bookings b join rooms r on r.id = b.room_id join room_types t on t.id = r.type_id
         left join emails e on e.booking_id = b.id
        where b.id = $1`,
      [id],
    )
  ).rows[0];
};

/** Unpaid holds one internet address may have at a time. Paying or running out of time frees a place. */
export const MAX_HOLDS = 5;

/**
 * Holds a room and opens a checkout for it. The price comes from the database only.
 * formKey is a random id made by the form. The same form sent again gets the hold it already has.
 * The stored key also covers what was entered, so a key alone never leads to someone else's booking.
 */
export async function createBooking(input: {
  slug: string; checkIn: string; checkOut: string; guests: number; email: string; locale: Locale;
  formKey?: string; address?: string | null;
}): Promise<string> {
  const email = input.email.trim().toLowerCase();
  const type = await getType(input.slug);
  if (
    !type || !validStay(input.checkIn, input.checkOut) ||
    !Number.isInteger(input.guests) || input.guests < 1 || input.guests > type.max_guests ||
    email.length > 254 || !/^[^\s@<>"\x00-\x1f]+@[^\s@<>"\x00-\x1f]+\.[^\s@<>"\x00-\x1f]+$/.test(email)
  ) throw new BookingError("INVALID");

  const holdKey = isUuid(input.formKey)
    ? createHash("sha256").update(JSON.stringify([input.formKey, type.id, input.checkIn, input.checkOut, input.guests, email])).digest("hex")
    : null;
  // Keyed with a secret the server always has, so the stored value does not reveal the address.
  const heldFrom = input.address ? createHmac("sha256", process.env.DATABASE_URL!).update(input.address).digest("hex") : null;

  const { id, repeat } = await tx(async (db) => {
    // The lock create_hold takes, taken earlier: copies of one form and the count below take turns too.
    await db.query("select pg_advisory_xact_lock(hashtext('create_hold'))");
    if (holdKey) {
      // Without a checkout after 2 minutes, the server stopped halfway and nobody can pay for it.
      await db.query(
        "update bookings set status = 'cancelled' where hold_key = $1 and status = 'hold' and checkout_url is null and created_at < now() - interval '2 minutes'",
        [holdKey],
      );
      const { rows } = await db.query("select id from bookings where hold_key = $1 and status = 'hold' and expires_at > now()", [holdKey]);
      if (rows[0]) return { id: rows[0].id as string, repeat: true };
    }
    if (heldFrom) {
      const { rows } = await db.query("select count(*) n from bookings where held_from = $1 and status = 'hold' and expires_at > now()", [heldFrom]);
      if (rows[0].n >= MAX_HOLDS) throw new BookingError("TOO_MANY");
    }
    const hold = await db.query("select create_hold($1, $2, $3, $4) as id", [type.id, input.checkIn, input.checkOut, email]);
    await db.query("update bookings set guests = $2, locale = $3, hold_key = $4, held_from = $5 where id = $1",
      [hold.rows[0].id, input.guests, input.locale, holdKey, heldFrom]);
    return { id: hold.rows[0].id as string, repeat: false };
  }).catch((e) => {
    throw e.message === "SOLD_OUT" ? new BookingError("SOLD_OUT") : e;
  });
  if (repeat) return id;

  try {
    const url = await createCheckout((await getBooking(id))!);
    await pool.query("update bookings set checkout_url = $2 where id = $1", [id, url]);
  } catch (e) {
    await pool.query("update bookings set status = 'cancelled' where id = $1 and status = 'hold'", [id]);
    throw e;
  }
  return id;
}

/**
 * Handles a paid checkout. A crash can happen between any two steps. Stripe then gets no 200 and
 * sends the event again, and the repeat does the missing refund or email instead of stopping at
 * "duplicate". "email_pending" means the booking is safe but Stripe should ask again. An email the mail service refused is recorded as failed and is not tried again.
 */
export async function handlePaid(eventId: string, bookingId: string, paymentRef: string) {
  const result = await tx(async (db) => {
    const r = (await db.query("select confirm_booking($1, $2) as r", [eventId, bookingId])).rows[0].r as string;
    if (r === "confirmed") await db.query("update bookings set payment_ref = $2 where id = $1", [bookingId, paymentRef]);
    return r;
  }).catch((e) => {
    if (e.code === "23503") return "needs_refund"; // paid for a booking that no longer exists
    throw e;
  });

  const b = await getBooking(bookingId);
  if (b?.payment_ref === paymentRef) {
    if (b.status === "confirmed" && !(await sendConfirmation(b))) return "email_pending";
    return result;
  }
  // This payment did not buy a room: the hold was gone, or the booking was already paid for.
  await refundPayment(paymentRef);
  await pool.query(
    "update bookings set status = 'refunded', payment_ref = $2 where id = $1 and status in ('expired','cancelled')",
    [bookingId, paymentRef],
  );
  await syncRefund(paymentRef);
  return "needs_refund";
}

/**
 * Makes a refunded booking agree with Stripe. A bank can reject a refund Stripe already accepted.
 * Events can repeat or arrive out of order, so what counts is Stripe's present answer, read again
 * until it matches what is stored.
 */
export async function syncRefund(paymentRef: string) {
  for (;;) {
    const { rows } = await pool.query("select status from bookings where payment_ref = $1 and status in ('refunded','refund_failed')", [paymentRef]);
    if (!rows[0]) return;
    const now = (await isRefunded(paymentRef)) ? "refunded" : "refund_failed";
    if (rows[0].status === now) return;
    await pool.query("update bookings set status = $3 where payment_ref = $1 and status = $2", [paymentRef, rows[0].status, now]);
  }
}

/** Manager refund. Check the role before calling this. No transaction is open while Stripe answers. */
export async function refundBooking(id: string): Promise<"refunded" | "already_refunded" | "busy" | "refused" | "not_confirmed"> {
  const b = (await pool.query("select status, payment_ref from bookings where id = $1", [id])).rows[0];
  if (b?.status === "refunded") return "already_refunded";
  if ((b?.status !== "confirmed" && b?.status !== "refund_failed") || !b.payment_ref) return "not_confirmed";
  try {
    await refundPayment(b.payment_ref);
  } catch (e) {
    if (isRefundBusy(e)) return "busy";
    if (isRefundRefused(e)) return "refused";
    throw e;
  }
  const result = await tx(async (db) => {
    const done = await db.query("update bookings set status = 'refunded' where id = $1 and status in ('confirmed','refund_failed')", [id]);
    // A second statement, so it also sees an email that was claimed while the first one waited.
    await db.query("update emails set status = 'cancelled' where booking_id = $1 and status = 'pending'", [id]);
    return done.rowCount ? "refunded" : "already_refunded";
  });
  await syncRefund(b.payment_ref); // in case it was rejected before the booking was marked
  return result;
}
