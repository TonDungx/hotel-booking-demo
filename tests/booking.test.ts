import pg from "pg";
import Stripe from "stripe";
import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, afterEach, beforeEach, expect, test, vi } from "vitest";
import { POST as emailApi } from "@/app/api/admin/email/route";
import { POST as refundApi } from "@/app/api/admin/refund/route";
import { POST as webhook } from "@/app/api/stripe/webhook/route";
import { createBooking, getBooking, MAX_HOLDS, refundBooking } from "@/lib/booking";
import { addDays, isDate, readStay, today } from "@/lib/dates";
import { asUser, pool } from "@/lib/db";
import { createCheckout, refundPayment, signedPaidEvent } from "@/lib/payments";
import { createSession, demoStaff, readSession } from "@/lib/session";

const refundDelay = vi.hoisted(() => ({ ms: 0 }));
const stripe = vi.hoisted(() => ({ client: undefined as import("stripe").default | undefined }));
vi.mock("@/lib/payments", async (original) => {
  const real = await original<typeof import("@/lib/payments")>();
  return {
    ...real,
    isRefunded: (ref: string) => real.isRefunded(ref, stripe.client),
    refundPayment: async (ref: string, client = stripe.client) => {
      await sleep(refundDelay.ms);
      return real.refundPayment(ref, client);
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
  stripe.client = undefined;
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

type FakeRefund = { id: string; amount: number; status: string };
/**
 * Stripe's refund endpoints as its documentation describes them: the first answer to a key is
 * repeated, a 500 included; a key in use gets a 409; a payment is never refunded beyond its amount.
 * fail: how many times a new request answers 500. hidden: the refund happens behind that 500.
 * refuse: Stripe turns down every new refund. onRefund: runs before Stripe's answer reaches the site.
 */
function fakeStripe({ refunds = [] as FakeRefund[], fail = 0, hidden = false, delay = 0, refuse = false, onRefund = async () => {} } = {}) {
  const paid = 6_800_000;
  const saved = new Map<string, { status: number; body: unknown }>();
  const running = new Set<string>();
  const keys: string[] = [];
  const error = (status: number, code: string, type = "invalid_request_error") => ({ status, body: { error: { type, code, message: code } } });
  async function create(key: string) {
    await sleep(delay);
    const left = paid - refunds.filter((r) => r.status !== "failed").reduce((n, r) => n + r.amount, 0);
    const broken = fail-- > 0;
    if (broken && !hidden) return error(500, "", "api_error");
    if (!left) return error(400, "charge_already_refunded");
    if (refuse) return error(400, "charge_disputed");
    const refund = { id: `re_${refunds.length}`, object: "refund", amount: left, status: "succeeded" };
    refunds.unshift(refund);
    await onRefund();
    return broken ? error(500, "", "api_error") : { status: 200, body: { ...refund } };
  }
  stripe.client = new Stripe("sk_test_x", {
    httpClient: Stripe.createFetchHttpClient(async (url: unknown, init?: RequestInit) => {
      const path = new URL(String(url)).pathname;
      if (init?.method !== "POST")
        return Response.json(path.startsWith("/v1/payment_intents/") ? { id: "pi_1", amount_received: paid } : { object: "list", data: refunds });
      const key = new Headers(init.headers).get("idempotency-key")!;
      keys.push(key);
      const old = saved.get(key);
      if (old) return Response.json(old.body, { status: old.status, headers: { "idempotent-replayed": "true" } });
      if (running.has(key)) { const e = error(409, "idempotency_key_in_use", "idempotency_error"); return Response.json(e.body, { status: e.status }); }
      running.add(key);
      const answer = await create(key);
      running.delete(key);
      saved.set(key, answer);
      return Response.json(answer.body, { status: answer.status });
    }),
  });
  return { refunds, saved, keys };
}
/** A confirmed booking paid with the fake Stripe payment. */
async function paidBooking() {
  const id = await createBooking(stay(10, 12));
  await webhook(signedPaidEvent(id, { eventId: "evt_1", paymentRef: "pi_1" }));
  expect(await status(id)).toBe("confirmed");
  return id;
}
const post = (api: typeof refundApi, bookingId: string) =>
  api(new Request("http://x", { method: "POST", body: JSON.stringify({ bookingId }) }));

const signed = (body: string) =>
  new Request("http://x", {
    method: "POST", body,
    headers: { "stripe-signature": Stripe.webhooks.generateTestHeaderString({ payload: body, secret: "whsec_simulated" }) },
  });
/** Stripe tells the site that something changed about a refund of pi_1. */
const refundEvent = (type = "refund.failed", secret = "whsec_simulated") => {
  const payload = JSON.stringify({ id: `evt_${crypto.randomUUID()}`, object: "event", type, data: { object: { id: "re_0", object: "refund", payment_intent: "pi_1" } } });
  return webhook(new Request("http://x", { method: "POST", body: payload, headers: { "stripe-signature": Stripe.webhooks.generateTestHeaderString({ payload, secret }) } }));
};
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
  expect(await refundBooking(id)).toBe("not_confirmed");
  await webhook(signedPaidEvent(id));
  expect(await refundBooking(id)).toBe("refunded");
  expect(await refundBooking(id)).toBe("already_refunded");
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
  expect(await refundBooking(ids[0])).toBe("refunded");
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
  expect((await Promise.all(both)).sort()).toEqual(["already_refunded", "refunded"]);
  expect(await status(id)).toBe("refunded");
});

test("refunded before the email went out: the email is cancelled for good", async () => {
  const id = await createBooking(stay(10, 12));
  const calls = fakeResend(async () => Response.json({ statusCode: 500, name: "application_error", message: "down" }, { status: 500 }));
  expect((await webhook(signedPaidEvent(id, { eventId: "evt_1" }))).status).toBe(503);
  await refundBooking(id);
  expect(await getBooking(id)).toMatchObject({ status: "refunded", email_status: "cancelled" });
  await forgetClaim();
  expect((await webhook(signedPaidEvent(id, { eventId: "evt_1" }))).status).toBe(200);
  expect((await post(emailApi, id)).status).toBe(409);
  expect(calls).toHaveLength(1);
  expect(await emailStatus(id)).toBe("cancelled");
});

test("refunded while the mail service is answering: the final status is what really happened", async () => {
  for (const [answer, want] of [[200, "sent"], [500, "cancelled"]] as const) {
    const id = await createBooking(stay(10, 12));
    const calls = fakeResend(async () => { await sleep(300); return Response.json({ id: "email_1", statusCode: answer, message: "x" }, { status: answer }); });
    const hook = webhook(signedPaidEvent(id));
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    await refundBooking(id);
    expect((await hook).status).toBe(200);
    expect(await emailStatus(id)).toBe(want);
  }
});

test("staff can send a refused or stuck email again, once per press", async () => {
  const id = await createBooking(stay(10, 12));
  const refused = () => Response.json({ statusCode: 422, name: "validation_error", message: "no" }, { status: 422 });
  const down = () => Response.json({ statusCode: 500, name: "application_error", message: "down" }, { status: 500 });
  const answers = [refused, down, () => Response.json({ id: "email_1" })];
  const calls = fakeResend(async (_, n) => { await sleep(100); return answers[n - 1](); });
  await webhook(signedPaidEvent(id));
  expect(await emailStatus(id)).toBe("failed");

  // Two people press at once: one attempt. It ends without a clear answer.
  expect((await Promise.all([post(emailApi, id), post(emailApi, id)])).map((r) => r.status)).toEqual([409, 409]);
  expect(calls).toHaveLength(2);
  expect(await emailStatus(id)).toBe("pending");
  await forgetClaim();
  expect((await post(emailApi, id)).status).toBe(200);
  expect((await post(emailApi, id)).status).toBe(200); // already sent, nothing goes out
  expect(await emailStatus(id)).toBe("sent");
  // A refused email gets a new key. An unclear one keeps its key, so Resend can drop a repeat.
  expect(calls.map((c) => c.key)).toEqual([`confirmation-${id}`, `confirmation-${id}-1`, `confirmation-${id}-1`]);
});

test("the server stopped after the refund and Stripe has forgotten the key: the booking catches up", async () => {
  const { refunds } = fakeStripe({ refunds: [{ id: "re_old", amount: 6_800_000, status: "succeeded" }] });
  const id = await paidBooking();
  expect(await (await post(refundApi, id)).json()).toEqual({ status: "refunded" });
  expect(await status(id)).toBe("refunded");
  expect(refunds).toHaveLength(1);
});

test("Stripe keeps repeating a saved 500: the next press gets through, and pays once", async () => {
  const { refunds, keys } = fakeStripe({ fail: 1 });
  const id = await paidBooking();
  await expect(refundBooking(id)).rejects.toThrow();
  expect(await status(id)).toBe("confirmed");
  expect(await refundBooking(id)).toBe("refunded");
  expect(refunds).toHaveLength(1);
  expect(keys.slice(0, 2)).toEqual(["refund-pi_1", "refund-pi_1"]); // the same key first, a new one only after a repeated answer
  expect(keys[2]).toMatch(/^refund-pi_1-.{36}$/);
});

test("a 500 that hides a finished refund counts as refunded", async () => {
  const { refunds } = fakeStripe({ fail: 1, hidden: true });
  const id = await paidBooking();
  expect(await refundBooking(id)).toBe("refunded");
  expect(refunds).toHaveLength(1);
});

test("a refund that failed at the bank, or covered only a part, does not count as refunded", async () => {
  const failed = fakeStripe({ refunds: [{ id: "re_failed", amount: 6_800_000, status: "failed" }] });
  failed.saved.set("refund-pi_1", { status: 200, body: { id: "re_failed", status: "succeeded" } });
  const first = await paidBooking();
  expect(await refundBooking(first)).toBe("refunded");
  expect(failed.refunds.map((r) => r.status)).toEqual(["succeeded", "failed"]);

  const part = fakeStripe({ refunds: [{ id: "re_part", amount: 800_000, status: "succeeded" }] });
  const id = await createBooking(stay(14, 16));
  await webhook(signedPaidEvent(id, { paymentRef: "pi_1" }));
  expect(await refundBooking(id)).toBe("refunded");
  expect(part.refunds.map((r) => r.amount)).toEqual([6_000_000, 800_000]);
});

test("three managers refund at once: one refund, and each gets a true answer", async () => {
  const { refunds } = fakeStripe({ delay: 300 });
  const id = await paidBooking();
  const res = await Promise.all([1, 2, 3].map(() => post(refundApi, id)));
  const answers = await Promise.all(res.map(async (r) => `${r.status} ${(await r.json()).status}`));
  expect(answers.sort()).toEqual(["200 refunded", "409 busy", "409 busy"]);
  expect(await (await post(refundApi, id)).json()).toEqual({ status: "already_refunded" });
  expect(refunds).toHaveLength(1);
});

test("the automatic refund for a late payment also gets past a saved 500", async () => {
  const { refunds } = fakeStripe({ fail: 1 });
  const id = await createBooking(stay(10, 12));
  await pool.query("update bookings set status = 'expired' where id = $1", [id]);
  const event = () => webhook(signedPaidEvent(id, { eventId: "evt_1", paymentRef: "pi_1" }));
  await expect(event()).rejects.toThrow();
  expect((await event()).status).toBe(200);
  expect(await status(id)).toBe("refunded");
  expect(refunds).toHaveLength(1);
});

test("the same form sent again gets the same hold, even five times at once", async () => {
  const formKey = crypto.randomUUID();
  const send = (more = {}) => createBooking({ ...stay(10, 12), formKey, ...more });
  const id = await send();
  expect(await Promise.all([1, 2, 3, 4, 5].map(() => send()))).toEqual(Array(5).fill(id));
  expect(await count("bookings")).toBe(1);

  // Other details are another booking: a key alone never opens the one it was used for.
  const other = await send({ email: "someone@example.com" });
  expect(other).not.toBe(id);
  expect((await getBooking(other))!.guest_email).toBe("someone@example.com");
  await expect(send({ guests: 3 })).rejects.toThrow("SOLD_OUT");

  // A hold that ran out or was paid for is finished, so the form starts a new one.
  await pool.query("update bookings set expires_at = now() - interval '1 second' where id = $1", [id]);
  const again = await send();
  expect(again).not.toBe(id);
  await webhook(signedPaidEvent(again));
  await expect(send()).rejects.toThrow("SOLD_OUT");
});

test("a hold left without a checkout by a stopped server is replaced, not returned", async () => {
  const formKey = crypto.randomUUID();
  const id = await createBooking({ ...stay(10, 12), formKey });
  await pool.query("update bookings set checkout_url = null where id = $1", [id]);
  expect(await createBooking({ ...stay(10, 12), formKey })).toBe(id); // may still be on its way
  await pool.query("update bookings set created_at = now() - interval '3 minutes' where id = $1", [id]);
  const next = await createBooking({ ...stay(10, 12), formKey });
  expect(next).not.toBe(id);
  expect(await status(id)).toBe("cancelled");
  expect((await getBooking(next))!.checkout_url).toBeTruthy();
});

test("one address cannot hold more than a few unpaid rooms, and others are not affected", async () => {
  const hold = (address: string | null, formKey?: string) => createBooking({ ...stay(10, 12, "garden"), address, formKey });
  const formKey = crypto.randomUUID();
  const first = await hold("203.0.113.7", formKey);
  const rest = await Promise.allSettled(Array.from({ length: 9 }, () => hold("203.0.113.7")));
  expect(rest.filter((r) => r.status === "fulfilled")).toHaveLength(MAX_HOLDS - 1);
  expect(rest.filter((r) => r.status === "rejected" && r.reason.message === "TOO_MANY")).toHaveLength(10 - MAX_HOLDS);
  expect(await hold("203.0.113.7", formKey)).toBe(first); // a repeat is not one more hold

  await hold("203.0.113.8");
  await hold(null);
  await webhook(signedPaidEvent(first)); // paying frees a place
  const next = await hold("203.0.113.7");
  await expect(hold("203.0.113.7")).rejects.toThrow("TOO_MANY");
  await pool.query("update bookings set expires_at = now() - interval '1 second' where id = $1", [next]);
  await hold("203.0.113.7");
  expect(JSON.stringify((await pool.query("select * from bookings")).rows)).not.toContain("203.0.113");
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
      return Response.json({ id: "x", url: "https://checkout.stripe.com/c/x", amount_received: 6_800_000, data: [] });
    }),
  });
  const b = (await getBooking(await createBooking(stay(10, 12))))!;
  expect(await createCheckout(b, client)).toBe("https://checkout.stripe.com/c/x");
  await refundPayment("pi_123", client);

  const [checkout, refund] = calls.filter((c) => c.key);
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

test("the bank rejects a refund later: staff see it and refund again, once", async () => {
  const { refunds } = fakeStripe();
  const id = await paidBooking();
  expect(await refundBooking(id)).toBe("refunded");
  const other = await createBooking(stay(10, 12)); // both attic rooms are sold again
  await createBooking(stay(10, 12));

  refunds[0].status = "failed";
  expect((await refundEvent("refund.failed", "whsec_wrong")).status).toBe(400);
  expect(await status(id)).toBe("refunded");
  for (const type of ["refund.updated", "refund.failed", "refund.failed"]) {
    expect((await refundEvent(type)).status).toBe(200);
    expect(await status(id)).toBe("refund_failed");
  }
  expect(await status(other)).toBe("hold");

  // Stripe still has its first answer saved, and three managers press at the same time.
  const all = await Promise.all([1, 2, 3].map(() => refundBooking(id)));
  expect(all).toContain("refunded");
  expect(await status(id)).toBe("refunded");
  expect(refunds.map((r) => r.status)).toEqual(["succeeded", "failed"]);

  await refundEvent("refund.failed"); // the old event, delivered again after the new refund
  expect(await status(id)).toBe("refunded");
  expect(await refundBooking(id)).toBe("already_refunded");
  expect(refunds).toHaveLength(2);
});

test("a refund is pending, then settles: the booking follows Stripe", async () => {
  const { refunds } = fakeStripe();
  const id = await paidBooking();
  await refundBooking(id);
  refunds[0].status = "pending";
  await refundEvent("refund.updated");
  expect(await status(id)).toBe("refunded");
  refunds[0].status = "canceled";
  await refundEvent("refund.updated");
  expect(await status(id)).toBe("refund_failed");
  refunds.unshift({ id: "re_dashboard", amount: 6_800_000, status: "succeeded" }); // made in the Stripe dashboard
  await refundEvent("refund.created");
  expect(await status(id)).toBe("refunded");
});

test("the rejection arrives before the booking is marked refunded: it is not lost", async () => {
  const fake = fakeStripe({ onRefund: async () => { fake.refunds[0].status = "failed"; await refundEvent(); } });
  const id = await paidBooking();
  await refundBooking(id);
  expect(await status(id)).toBe("refund_failed");
});

test("the refund of a late payment is rejected: the booking shows it", async () => {
  const fake = fakeStripe({ onRefund: async () => { fake.refunds[0].status = "failed"; await refundEvent(); } });
  const id = await createBooking(stay(10, 12));
  await pool.query("update bookings set status = 'expired' where id = $1", [id]);
  await webhook(signedPaidEvent(id, { paymentRef: "pi_1" }));
  expect(await status(id)).toBe("refund_failed");
});

test("Stripe refuses to refund: staff are told, and the booking stays as it was", async () => {
  const { refunds } = fakeStripe({ refuse: true });
  const id = await paidBooking();
  const res = await post(refundApi, id);
  expect([res.status, await res.json()]).toEqual([409, { status: "refused" }]);
  expect(await status(id)).toBe("confirmed");
  expect(refunds).toHaveLength(0);
});

test("the server stopped before the email was written: staff can still send it, once", async () => {
  const calls = fakeResend(accepted);
  const id = await paidBooking();
  await pool.query("delete from emails");
  calls.length = 0;
  expect(await (await post(emailApi, id)).json()).toEqual({ status: "sent" });
  await post(emailApi, id);
  expect(calls).toHaveLength(1);
  expect(await emailStatus(id)).toBe("sent");
});
