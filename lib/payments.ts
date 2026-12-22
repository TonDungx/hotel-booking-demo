import Stripe from "stripe";
import { appUrl, requireSimulation, usesStripe } from "./config";
import type { Booking } from "./booking";

const stripe = () => new Stripe(process.env.STRIPE_SECRET_KEY!);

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

/** Safe to repeat: the idempotency key makes Stripe return the first refund again. */
export async function refundPayment(ref: string, client?: Stripe) {
  if (ref.startsWith("sim_")) return; // simulated or seeded payment, no money moved
  await (client ?? stripe()).refunds.create({ payment_intent: ref }, { idempotencyKey: `refund-${ref}` });
}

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
