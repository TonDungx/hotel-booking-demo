import type { Locale } from "./i18n";
import { validStay } from "./dates";
import { pool, tx } from "./db";
import { sendConfirmation } from "./email";
import { createCheckout, refundPayment } from "./payments";

export type RoomType = {
  id: number; slug: string; name_vi: string; name_en: string; max_guests: number; price_vnd: number;
  description_vi: string; description_en: string; beds_vi: string; beds_en: string; size_m2: number; image: string;
};
export type Booking = {
  id: string; guest_email: string; check_in: string; check_out: string; total_vnd: number;
  status: "hold" | "confirmed" | "expired" | "cancelled" | "refunded"; expires_at: Date; created_at: Date;
  guests: number; locale: Locale; checkout_url: string | null; payment_ref: string | null;
  number: string; slug: string; name_vi: string; name_en: string; email_status: string | null;
};
export type BoardRoom = { number: string; slug: string; free: boolean };

export class BookingError extends Error {
  constructor(public code: "INVALID" | "SOLD_OUT") {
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

/** Holds a room and opens a checkout for it. The price comes from the database only. */
export async function createBooking(input: {
  slug: string; checkIn: string; checkOut: string; guests: number; email: string; locale: Locale;
}): Promise<string> {
  const email = input.email.trim().toLowerCase();
  const type = await getType(input.slug);
  if (
    !type || !validStay(input.checkIn, input.checkOut) ||
    !Number.isInteger(input.guests) || input.guests < 1 || input.guests > type.max_guests ||
    email.length > 254 || !/^[^\s@<>"\x00-\x1f]+@[^\s@<>"\x00-\x1f]+\.[^\s@<>"\x00-\x1f]+$/.test(email)
  ) throw new BookingError("INVALID");

  const id = await tx(async (db) => {
    const hold = await db.query("select create_hold($1, $2, $3, $4) as id", [type.id, input.checkIn, input.checkOut, email]);
    await db.query("update bookings set guests = $2, locale = $3 where id = $1", [hold.rows[0].id, input.guests, input.locale]);
    return hold.rows[0].id as string;
  }).catch((e) => {
    throw e.message === "SOLD_OUT" ? new BookingError("SOLD_OUT") : e;
  });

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
  return "needs_refund";
}

/** Manager refund. Check the role before calling this. No transaction is open while Stripe answers; a repeat gets the same refund. */
export async function refundBooking(id: string) {
  const { rows } = await pool.query("select payment_ref from bookings where id = $1 and status = 'confirmed'", [id]);
  if (!rows[0]?.payment_ref) return false;
  await refundPayment(rows[0].payment_ref);
  return (await pool.query("update bookings set status = 'refunded' where id = $1 and status = 'confirmed'", [id])).rowCount === 1;
}
