import Stripe from "stripe";
import { handlePaid, isUuid, syncRefund } from "@/lib/booking";
import { webhookSecret } from "@/lib/payments";

export async function POST(req: Request) {
  const secret = webhookSecret();
  let event: Stripe.Event;
  try {
    // The signature covers the exact bytes Stripe sent, so read the raw body, not JSON.
    event = Stripe.webhooks.constructEvent(await req.text(), req.headers.get("stripe-signature") ?? "", secret);
  } catch {
    return Response.json({ error: "invalid signature" }, { status: 400 });
  }

  if (!event?.type) return Response.json({ error: "not an event" }, { status: 400 });
  if (event.type === "refund.failed" || event.type === "refund.updated" || event.type === "refund.created") {
    const paid = event.data.object.payment_intent;
    if (paid) await syncRefund(typeof paid === "string" ? paid : paid.id);
    return Response.json({ result: "refund_checked" });
  }
  if (event.type !== "checkout.session.completed") return Response.json({ result: "ignored" });
  const s = event.data.object;
  const bookingId = s.metadata?.booking_id;
  const ref = typeof s.payment_intent === "string" ? s.payment_intent : s.payment_intent?.id;
  if (s.payment_status !== "paid" || !ref || !isUuid(bookingId))
    return Response.json({ result: "ignored" });

  // If this throws, Stripe gets a 500 and sends the event again.
  const result = await handlePaid(event.id, bookingId, ref);
  return Response.json({ result }, { status: result === "email_pending" ? 503 : 200 }); // 503: same, for the email
}
