import pg from "pg";
import Stripe from "stripe";
import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, afterEach, beforeEach, expect, test, vi } from "vitest";
import { POST as refundApi } from "@/app/api/admin/refund/route";
import { POST as webhook } from "@/app/api/stripe/webhook/route";
import { createBooking, getBooking, refundBooking } from "@/lib/booking";
import { addDays, isDate, readStay, today } from "@/lib/dates";
import { asUser, pool } from "@/lib/db";
import { createCheckout, refundPayment, signedPaidEvent } from "@/lib/payments";
import { createSession, demoStaff, readSession } from "@/lib/session";

const refundDelay = vi.hoisted(() => ({ ms: 0 }));
vi.mock("@/lib/payments", async (original) => {
  const real = await original<typeof import("@/lib/payments")>();
  return {
    ...real,
    refundPayment: async (...args: Parameters<typeof real.refundPayment>) => {
      await sleep(refundDelay.ms);
      return real.refundPayment(...args);
    },
  };
});
vi.mock("@/lib/auth", () => ({ getStaff: async () => ({ userId: "x", role: "manager" }) }));

// Every test starts with an empty hotel. "attic" has two rooms.
beforeEach(async () => {
  await pool.query("truncate bookings, payment_events, emails");
});
afterEach(() => {
  refundDelay.ms = 0;
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
afterAll(() => pool.end());

const day = (n: number) => addDays(today(), n);
const stay = (from: number, to: number, slug = "attic") => ({
  slug, checkIn: day(from), checkOut: day(to), guests: 2, email: "test@example.com", locale: "en" as const,
});
const status = async (id: string) => (await getBooking(id))!.status;
/** Answers for Resend. Each call is recorded with its idempotency key and body. */
function fakeResend(answer: (signal: AbortSignal | undefined, call: number) => Promise<Response>) {
  const calls: { key: string | null; to: string; subject: string; html: string }[] = [];
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", async (_: unknown, init: RequestInit) => {
    calls.push({ key: new Headers(init.headers).get("idempotency-key"), ...JSON.parse(String(init.body)) });
    return answer(init.signal ?? undefined, calls.length);
  });
  return calls;
}
const accepted = async () => Response.json({ id: "email_1" });
const emailStatus = async (id: string) => (await getBooking(id))!.email_status;
const forgetClaim = () => pool.query("update emails set claimed_at = now() - interval '10 minutes'");

/** Open transactions with nothing running, seen from a connection outside the app's pool. */
async function idleTransactions() {
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const { rows } = await db.query("select count(*)::int n from pg_stat_activity where datname = current_database() and state = 'idle in transaction'");
  await db.end();
  return rows[0].n as number;
}

const signed = (body: string) =>
  new Request("http://x", {
    method: "POST", body,
    headers: { "stripe-signature": Stripe.webhooks.generateTestHeaderString({ payload: body, secret: "whsec_simulated" }) },
  });
const count = async (table: string) => (await pool.query(`select count(*)::int n from ${table}`)).rows[0].n;

test("two guests, same dates, one room left: the second is refused", async () => {
  await createBooking(stay(10, 12));
  await createBooking(stay(10, 12));
  await expect(createBooking(stay(11, 13))).rejects.toThrow("SOLD_OUT");
});

test("the database itself refuses an overlapping booking", async () => {
  const insert = "insert into bookings (room_id, guest_email, check_in, check_out, total_vnd) select min(id), 'a@example.com', $1::date, $2::date, 1 from rooms";
  await pool.query(insert, [day(5), day(8)]);
  await expect(pool.query(insert, [day(7), day(9)])).rejects.toMatchObject({ code: "23P01" });
});

test("one guest leaves on day 10 and another arrives on day 10", async () => {
  await createBooking(stay(8, 10));
  await createBooking(stay(8, 10));
  await createBooking(stay(10, 12));
  await createBooking(stay(10, 12));
  expect(await count("bookings")).toBe(4);
});

test("an expired hold frees the room", async () => {
  const id = await createBooking(stay(10, 12));
  await createBooking(stay(10, 12));
  await expect(createBooking(stay(10, 12))).rejects.toThrow("SOLD_OUT");
  await pool.query("update bookings set expires_at = now() - interval '1 second' where id = $1", [id]);
  await createBooking(stay(10, 12));
  expect(await status(id)).toBe("expired");
});

test("20 guests race for the last room: exactly one gets it", async () => {
  // 20 real connections, so the requests truly overlap.
  const race = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 20 });
  const clients = await Promise.all(Array.from({ length: 20 }, () => race.connect()));
  const type = (await pool.query("select id from room_types where slug = 'attic'")).rows[0].id;
  // Without the lock in create_hold this deadlocks in some rounds, so run several.
  for (let round = 0; round < 10; round++) {
    const from = 20 + round * 3;
    await createBooking(stay(from, from + 2));
    const all = await Promise.allSettled(
      clients.map((c) => c.query("select create_hold($1, $2, $3, 'race@example.com')", [type, day(from), day(from + 2)])),
    );
    expect(all.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(all.filter((r) => r.status === "rejected" && r.reason.message === "SOLD_OUT")).toHaveLength(19);
  }
  clients.forEach((c) => c.release());
  await race.end();
});

test("the same race through the app: one booking, 19 clear sold-out answers", async () => {
  await createBooking(stay(10, 12));
  const all = await Promise.allSettled(Array.from({ length: 20 }, () => createBooking(stay(10, 12))));
  expect(all.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(all.filter((r) => r.status === "rejected" && r.reason.message === "SOLD_OUT")).toHaveLength(19);
});

test("webhook with a wrong signature: 400 and nothing changes", async () => {
  const id = await createBooking(stay(10, 12));
  const res = await webhook(signedPaidEvent(id, { secret: "whsec_wrong" }));
  expect(res.status).toBe(400);
  expect((await webhook(new Request("http://x", { method: "POST", body: "{}" }))).status).toBe(400);
  expect(await status(id)).toBe("hold");
  expect(await count("payment_events")).toBe(0);
});

test("the same event three times: one confirmation, one email", async () => {
  const id = await createBooking(stay(10, 12));
  const results = [];
  for (let i = 0; i < 3; i++)
    results.push((await (await webhook(signedPaidEvent(id, { eventId: "evt_1" }))).json()).result);
  expect(results).toEqual(["confirmed", "duplicate", "duplicate"]);
  expect(await status(id)).toBe("confirmed");
  expect(await count("payment_events")).toBe(1);
  expect(await count("emails")).toBe(1);
});

test("the same event three times at once: one confirmation, one email", async () => {
  const id = await createBooking(stay(10, 12));
  const res = await Promise.all([1, 2, 3].map(() => webhook(signedPaidEvent(id, { eventId: "evt_1" }))));
  const results = await Promise.all(res.map(async (r) => (await r.json()).result));
  expect(results.sort()).toEqual(["confirmed", "duplicate", "duplicate"]);
  expect(await count("emails")).toBe(1);
});

test("paid after the hold was given away: refunded, never confirmed", async () => {
  const id = await createBooking(stay(10, 12));
  await pool.query("update bookings set status = 'expired' where id = $1", [id]);
  const res = await webhook(signedPaidEvent(id));
  expect((await res.json()).result).toBe("needs_refund");
  expect(await status(id)).toBe("refunded");
  expect(await count("emails")).toBe(0);
});

test("a second payment for a confirmed booking is refunded and the booking stays", async () => {
  const id = await createBooking(stay(10, 12));
  await webhook(signedPaidEvent(id));
  const res = await webhook(signedPaidEvent(id, { paymentRef: "sim_second" }));
  expect((await res.json()).result).toBe("needs_refund");
  expect(await status(id)).toBe("confirmed");
});

test("an unpaid session does not confirm", async () => {
  const id = await createBooking(stay(10, 12));
  const paid = signedPaidEvent(id);
  const body = (await paid.text()).replace('"paid"', '"unpaid"');
  const signature = Stripe.webhooks.generateTestHeaderString({ payload: body, secret: "whsec_simulated" });
  await webhook(new Request("http://x", { method: "POST", body, headers: { "stripe-signature": signature } }));
  expect(await status(id)).toBe("hold");
});

test("extra price fields are ignored: the total comes from the database", async () => {
  const id = await createBooking({ ...stay(10, 13), total_vnd: 1, price_vnd: 1, amount: 1 } as never);
  expect((await getBooking(id))!.total_vnd).toBe(3 * 3_400_000);
});

test("bad input is refused", async () => {
  for (const bad of [
    { checkIn: day(-1) }, { checkOut: day(10) }, { checkOut: day(60) }, { checkIn: "2027-02-31" },
    { guests: 9 }, { guests: 0 }, { guests: 1.5 }, { email: "nope" }, { email: "a\0@example.com" }, { slug: "none" }, { slug: "\0" },
  ])
    await expect(createBooking({ ...stay(10, 12), ...bad }), JSON.stringify(bad)).rejects.toThrow("INVALID");
});

test("refund works once, and only for a confirmed booking", async () => {
  const id = await createBooking(stay(10, 12));
  expect(await refundBooking(id)).toBe(false);
  await webhook(signedPaidEvent(id));
  expect(await refundBooking(id)).toBe(true);
  expect(await refundBooking(id)).toBe(false);
  await webhook(signedPaidEvent(id, { eventId: "evt_again" }));
  expect(await status(id)).toBe("refunded");
});

test("an email Resend refuses is recorded as failed, and the booking stays confirmed", async () => {
  const id = await createBooking(stay(10, 12));
  const calls = fakeResend(async () =>
    Response.json({ statusCode: 422, name: "validation_error", message: "bad address" }, { status: 422 }));
  for (let i = 0; i < 2; i++) expect((await webhook(signedPaidEvent(id, { eventId: "evt_1" }))).status).toBe(200);
  expect(calls).toHaveLength(1);
  expect(await getBooking(id)).toMatchObject({ status: "confirmed", email_status: "failed" });
});

test("with a Resend key the email is sent once, in the guest's language", async () => {
  const id = await createBooking({ ...stay(10, 12), locale: "vi" });
  const calls = fakeResend(accepted);
  for (let i = 0; i < 3; i++) expect((await webhook(signedPaidEvent(id, { eventId: "evt_1" }))).status).toBe(200);
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({ to: "test@example.com", subject: expect.stringContaining("Xác nhận đặt phòng") });
  expect(await emailStatus(id)).toBe("sent");
});

test("a slow mail service holds no database connection and does not delay a refund", async () => {
  const ids = [];
  for (let i = 0; i < 5; i++) ids.push(await createBooking(stay(10, 12, "garden")));
  const calls = fakeResend(async () => { await sleep(2000); return accepted(); });
  const hooks = ids.map((id) => webhook(signedPaidEvent(id)));
  await vi.waitFor(() => expect(calls).toHaveLength(5));

  expect(await idleTransactions()).toBe(0);
  const start = Date.now();
  await pool.query("select 1");
  expect(await refundBooking(ids[0])).toBe(true);
  expect(Date.now() - start).toBeLessThan(1000);

  expect((await Promise.all(hooks)).map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
  for (const id of ids) expect(await emailStatus(id)).toBe("sent");
});

test("ten copies of one event at once send one email, and none says done before it is", async () => {
  const id = await createBooking(stay(10, 12));
  const calls = fakeResend(async () => { await sleep(500); return accepted(); });
  const event = () => webhook(signedPaidEvent(id, { eventId: "evt_1" }));
  const codes = (await Promise.all(Array.from({ length: 10 }, event))).map((r) => r.status).sort();
  expect(codes).toEqual([200, ...Array(9).fill(503)]); // 503 makes Stripe ask again later
  expect((await event()).status).toBe(200);
  expect(calls).toHaveLength(1);
  expect(await emailStatus(id)).toBe("sent");
});

test("no answer from Resend in time: not called refused, and tried again later with the same key", async () => {
  const id = await createBooking(stay(10, 12));
  const limit = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => {
    const c = new AbortController();
    setTimeout(() => c.abort(new DOMException("too slow", "TimeoutError")), 50);
    return c.signal;
  });
  const calls = fakeResend((signal, n) =>
    n > 1 ? accepted() : new Promise((_, reject) => signal?.addEventListener("abort", () => reject(signal.reason))));
  const event = () => webhook(signedPaidEvent(id, { eventId: "evt_1" }));

  expect((await event()).status).toBe(503);
  expect(limit.mock.calls[0][0]).toBeLessThanOrEqual(30_000);
  expect(await getBooking(id)).toMatchObject({ status: "confirmed", email_status: "pending" });
  expect((await event()).status).toBe(503); // too soon: the first attempt may still arrive
  expect(calls).toHaveLength(1);

  await pool.query("update room_types set name_en = name_en || ' (new name)' where slug = 'attic'");
  await forgetClaim();
  expect((await event()).status).toBe(200);
  await pool.query("update room_types set name_en = 'Attic Suite' where slug = 'attic'");
  expect(calls[1]).toEqual(calls[0]); // Resend only drops a repeat when key and content are the same
  expect(calls[0].key).toBe(`confirmation-${id}`);
  expect(await emailStatus(id)).toBe("sent");
});

test("a server that stops before saving the result: the next delivery repeats the same email, once", async () => {
  const id = await createBooking(stay(10, 12));
  const calls = fakeResend(async () => { await sleep(500); return accepted(); }); // long enough for the copies to overlap
  const query = pool.query.bind(pool) as (...args: unknown[]) => Promise<unknown>;
  const stopped = vi.spyOn(pool, "query").mockImplementation(((...args: unknown[]) =>
    String(args[0]).startsWith("update emails") ? Promise.reject(new Error("server stopped")) : query(...args)) as never);
  const event = () => webhook(signedPaidEvent(id, { eventId: "evt_1" }));
  await expect(event()).rejects.toThrow("server stopped"); // Stripe sees a 500 and delivers again
  stopped.mockRestore();
  expect(await getBooking(id)).toMatchObject({ status: "confirmed", email_status: "pending" });

  await forgetClaim();
  expect((await Promise.all([event(), event(), event()])).map((r) => r.status).sort()).toEqual([200, 503, 503]);
  expect(calls).toHaveLength(2); // one before the stop, one after, with the same key so Resend drops the repeat
  expect(calls[1]).toEqual(calls[0]);
  expect(await emailStatus(id)).toBe("sent");
});

test("a server that stops before the email is written at all: the next delivery sends it", async () => {
  const id = await createBooking(stay(10, 12));
  await pool.query("select confirm_booking('evt_1', $1)", [id]);
  await pool.query("update bookings set payment_ref = $2 where id = $1", [id, `sim_${id}`]);
  const calls = fakeResend(accepted);
  expect((await webhook(signedPaidEvent(id, { eventId: "evt_1" }))).status).toBe(200);
  expect(calls).toHaveLength(1);
  expect(await emailStatus(id)).toBe("sent");
});

test("Resend out of order (500): the email waits for the next delivery", async () => {
  const id = await createBooking(stay(10, 12));
  fakeResend(async (_, n) => (n > 1 ? accepted() : Response.json({ statusCode: 500, name: "application_error", message: "down" }, { status: 500 })));
  expect((await webhook(signedPaidEvent(id, { eventId: "evt_1" }))).status).toBe(503);
  expect(await emailStatus(id)).toBe("pending");
  await forgetClaim();
  expect((await webhook(signedPaidEvent(id, { eventId: "evt_1" }))).status).toBe(200);
  expect(await emailStatus(id)).toBe("sent");
});

test("a slow refund holds no database connection, and a double click refunds once", async () => {
  const id = await createBooking(stay(10, 12));
  await webhook(signedPaidEvent(id));
  refundDelay.ms = 800;
  const both = [refundBooking(id), refundBooking(id)];
  await sleep(300);
  expect(await idleTransactions()).toBe(0);
  expect((await Promise.all(both)).sort()).toEqual([false, true]);
  expect(await status(id)).toBe("refunded");
});

test("ids that only look like UUIDs, and empty bodies, are refused without a crash", async () => {
  const refund = (body: string) => refundApi(new Request("http://x", { method: "POST", body }));
  for (const bad of ["-".repeat(36), "a".repeat(36)]) {
    expect(await getBooking(bad)).toBeUndefined();
    expect((await refund(JSON.stringify({ bookingId: bad }))).status).toBe(400);
    expect((await webhook(signedPaidEvent(bad))).status).toBe(200);
  }
  for (const body of ["null", "1", "[]", "{}", ""]) expect((await refund(body)).status, body).toBe(400);
  for (const body of ["null", "1", "[]", "{}"]) expect((await webhook(signed(body))).status, body).toBe(400);
});

test("dates in an address: far years are refused, bad ones are reported", () => {
  for (const bad of ["9999-12-31", "0000-01-01", "0001-01-01", "2027-02-30", "x"]) expect(isDate(bad), bad).toBe(false);
  expect(readStay({ in: day(-3), out: day(-1) })).toMatchObject({ checkIn: today(), replaced: true });
  expect(readStay({ in: day(3) }).replaced).toBe(true);
  expect(readStay({ in: day(3), out: day(4), guests: "9" })).toMatchObject({ checkIn: day(3), guests: 2, replaced: true });
  expect(readStay({ in: day(3), out: day(4), guests: "3" }).replaced).toBe(false);
  expect(readStay({}).replaced).toBe(false);
});

test("row level security: what each role can read and change", async () => {
  await createBooking(stay(10, 12));
  const as = <T>(id: string, sql: string) => asUser(id, (db) => db.query(sql)) as Promise<pg.QueryResult>;
  const stranger = "11111111-1111-4111-8111-111111111111";
  const price = "update room_types set price_vnd = price_vnd where slug = 'attic'";

  expect((await as(stranger, "select * from bookings")).rowCount).toBe(0);
  expect((await as(stranger, "select * from room_types")).rowCount).toBe(4);
  expect((await as(stranger, price)).rowCount).toBe(0);
  expect((await as(demoStaff.reception, "select * from bookings")).rowCount).toBe(1);
  expect((await as(demoStaff.reception, price)).rowCount).toBe(0);
  expect((await as(demoStaff.manager, price)).rowCount).toBe(1);
  expect((await as(demoStaff.reception, "select * from staff")).rowCount).toBe(1);

  // Nobody can change a booking, a role, or call the server-only functions through the public API.
  for (const sql of [
    "update bookings set status = 'confirmed'",
    "update staff set role = 'manager'",
    "select confirm_booking('evt', gen_random_uuid())",
    "select create_hold(1, current_date, current_date + 1, 'a@example.com')",
    "select take_free_room(1, current_date, current_date + 1, 'a@example.com')",
    "select reset_demo()",
    "select * from payment_events",
  ])
    await expect(as(demoStaff.manager, sql), sql).rejects.toMatchObject({ code: "42501" });
});

test("anonymous visitors can read room types and nothing else", async () => {
  const db = await pool.connect();
  try {
    await db.query("set role anon");
    expect((await db.query("select * from room_types")).rowCount).toBe(4);
    for (const t of ["rooms", "bookings", "staff", "emails", "payment_events"])
      await expect(db.query(`select * from ${t}`), t).rejects.toMatchObject({ code: "42501" });
  } finally {
    await db.query("reset role");
    db.release();
  }
});

test("Stripe requests: whole dong, booking id, over 30 minutes, idempotent refund", async () => {
  const calls: { url: string; body: URLSearchParams; key: string | null }[] = [];
  const client = new Stripe("sk_test_x", {
    httpClient: Stripe.createFetchHttpClient(async (url: unknown, init?: RequestInit) => {
      calls.push({ url: String(url), body: new URLSearchParams(String(init?.body)), key: new Headers(init?.headers).get("idempotency-key") });
      return Response.json({ id: "x", url: "https://checkout.stripe.com/c/x" });
    }),
  });
  const b = (await getBooking(await createBooking(stay(10, 12))))!;
  expect(await createCheckout(b, client)).toBe("https://checkout.stripe.com/c/x");
  await refundPayment("pi_123", client);

  const [checkout, refund] = calls;
  expect(checkout.url).toContain("/v1/checkout/sessions");
  expect(checkout.body.get("line_items[0][price_data][unit_amount]")).toBe("6800000");
  expect(checkout.body.get("line_items[0][price_data][currency]")).toBe("vnd");
  expect(checkout.body.get("metadata[booking_id]")).toBe(b.id);
  const seconds = Number(checkout.body.get("expires_at")) - Date.now() / 1000;
  expect(seconds).toBeGreaterThan(30 * 60);
  expect(seconds).toBeLessThan(35 * 60);
  expect(refund.body.get("payment_intent")).toBe("pi_123");
  expect(refund.key).toBe("refund-pi_123");
});

test("simulated payments stay off in production unless switched on", async () => {
  const id = await createBooking(stay(10, 12));
  const b = (await getBooking(id))!;
  vi.stubEnv("NODE_ENV", "production");
  await expect(createCheckout(b)).rejects.toThrow("disabled in production");
  await expect(webhook(new Request("http://x", { method: "POST", body: "{}" }))).rejects.toThrow("disabled in production");
  expect(() => createSession(demoStaff.manager)).toThrow("disabled in production");
  // No checkout means no hold left behind.
  await expect(createBooking(stay(20, 22))).rejects.toThrow("disabled in production");
  vi.stubEnv("ALLOW_SIMULATED", "1");
  vi.stubEnv("SESSION_SECRET", "x");
  expect(readSession(createSession(demoStaff.manager))).toBe(demoStaff.manager);
  expect(readSession(createSession(demoStaff.reception).replace(/1\./, "2."))).toBeNull();
  expect(await createCheckout(b)).toContain("/checkout/");
  vi.unstubAllEnvs();
  expect((await pool.query("select status from bookings where check_in = $1", [day(20)])).rows).toEqual([{ status: "cancelled" }]);
});
