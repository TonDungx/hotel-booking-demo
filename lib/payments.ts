import Stripe from "stripe";
import { appUrl, requireSimulation, usesStripe } from "./config";
import type { Booking } from "./booking";

// Short enough that a hold still without a checkout after 2 minutes has been abandoned (see createBooking).
const stripe = () => new Stripe(process.env.STRIPE_SECRET_KEY!, { timeout: 20_000, maxNetworkRetries: 1 });

export function webhookSecret() {
  if (process.env.STRIPE_WEBHOOK_SECRET) return process.env.STRIPE_WEBHOOK_SECRET;
  if (usesStripe()) throw new Error("STRIPE_WEBHOOK_SECRET is not set.");
  requireSimulation("payments", "STRIPE_SECRET_KEY");
  return "whsec_simulated";
}

/** Returns the page where the guest pays. */
export async function createCheckout(b: Booking, client?: Stripe): Promise<string> {
  if (!client && !usesStripe()) {
    requireSimulation("payments", "STRIPE_SECRET_KEY");
    return `/${b.locale}/checkout/${b.id}`;
  }
  const page = `${appUrl}/${b.locale}/booking/${b.id}`;
  const session = await (client ?? stripe()).checkout.sessions.create(
    {
      mode: "payment",
      allowed_payment_method_types: ["card"], // cards settle at once, so "completed" means paid
      customer_email: b.guest_email,
      locale: b.locale,
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: "vnd", // zero-decimal currency: send dong as is, not multiplied by 100
            unit_amount: b.total_vnd,
            product_data: { name: `${b.locale === "vi" ? b.name_vi : b.name_en}, ${b.check_in} – ${b.check_out}` },
          },
        },
      ],
      metadata: { booking_id: b.id },
      // Stripe rejects anything under 30 minutes on arrival, so leave 30 seconds for the request itself.
      expires_at: Math.floor(Date.now() / 1000) + 30 * 60 + 30,
      success_url: `${page}?paid=1`,
      cancel_url: page,
    },
    { idempotencyKey: `checkout-${b.id}` },
  );
  return session.url!;
}

/** Whether Stripe has already given the whole payment back. Failed and cancelled refunds do not count. */
export async function isRefunded(ref: string, client?: Stripe) {
  if (ref.startsWith("sim_")) return true; // no money moved, so nothing can come back
  const s = client ?? stripe();
  const [payment, refunds] = await Promise.all([
    s.paymentIntents.retrieve(ref),
    s.refunds.list({ payment_intent: ref, limit: 100 }),
  ]);
  const back = refunds.data
    .filter((r) => r.status !== "failed" && r.status !== "canceled")
    .reduce((sum, r) => sum + r.amount, 0);
  return back > 0 && back >= payment.amount_received;
}

/**
 * Gives the whole payment back once, however often it is called. Returns when the money is on its way.
 * Stripe repeats its first answer to an idempotency key for at least 24 hours, a 500 included, and
 * forgets the key later. So Stripe's own list of refunds decides, and a saved answer that did not
 * lead to a refund is replaced by a request with a new key. That cannot pay twice: Stripe never
 * refunds more than is left of a payment.
 */
export async function refundPayment(ref: string, client?: Stripe) {
  if (ref.startsWith("sim_")) return; // simulated or seeded payment, no money moved
  const s = client ?? stripe();
  if (await isRefunded(ref, s)) return;

  /** Returns whether the answer was only a saved copy of an earlier one. */
  const refund = async (idempotencyKey: string) => {
    let headers: Record<string, string> | undefined;
    try {
      headers = (await s.refunds.create({ payment_intent: ref }, { idempotencyKey, maxNetworkRetries: 0 })).lastResponse.headers;
    } catch (e) {
      headers = e instanceof Stripe.errors.StripeError ? e.headers : undefined;
      // The refund may exist all the same: an earlier one, or one behind a 500 or a lost answer.
      if (headers?.["idempotent-replayed"] !== "true" && !(await isRefunded(ref, s))) throw e;
    }
    return headers?.["idempotent-replayed"] === "true";
  };
  if ((await refund(`refund-${ref}`)) && !(await isRefunded(ref, s))) await refund(`refund-${ref}-${crypto.randomUUID()}`);
}

/** Stripe will not refund this payment, however often it is asked: it is disputed, for example. */
export const isRefundRefused = (e: unknown) => e instanceof Stripe.errors.StripeInvalidRequestError;

/** Someone else's refund of the same payment is running at this moment. */
export const isRefundBusy = (e: unknown) =>
  e instanceof Stripe.errors.StripeError && (e.code === "idempotency_key_in_use" || e.code === "lock_timeout");

/** The event Stripe would send, signed the way Stripe signs it. Used by the simulated checkout and the tests. */
export function signedPaidEvent(bookingId: string, opts: { eventId?: string; paymentRef?: string; secret?: string } = {}) {
  const payload = JSON.stringify({
    id: opts.eventId ?? `evt_sim_${crypto.randomUUID()}`,
    object: "event",
    type: "checkout.session.completed",
    data: {
      object: {
        id: `cs_sim_${bookingId}`,
        object: "checkout.session",
        payment_status: "paid",
        payment_intent: opts.paymentRef ?? `sim_${bookingId}`,
        metadata: { booking_id: bookingId },
      },
    },
  });
  const signature = Stripe.webhooks.generateTestHeaderString({ payload, secret: opts.secret ?? webhookSecret() });
  return new Request(`${appUrl}/api/stripe/webhook`, {
    method: "POST",
    headers: { "stripe-signature": signature },
    body: payload,
  });
}
