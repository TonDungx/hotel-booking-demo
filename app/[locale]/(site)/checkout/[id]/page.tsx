import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { POST as stripeWebhook } from "@/app/api/stripe/webhook/route";
import { getBooking } from "@/lib/booking";
import { requireSimulation, usesStripe } from "@/lib/config";
import { fill, money } from "@/lib/format";
import { getDict } from "@/lib/i18n";
import { signedPaidEvent } from "@/lib/payments";

export const metadata: Metadata = { title: "Checkout", robots: { index: false } };

/** Stands in for Stripe Checkout when there is no Stripe key. */
export default async function SimulatedCheckout({ params }: PageProps<"/[locale]/checkout/[id]">) {
  const { locale, id } = await params;
  const b = usesStripe() ? undefined : await getBooking(id);
  if (!b) notFound();
  requireSimulation("payments", "STRIPE_SECRET_KEY");
  const t = getDict(locale);
  const open = b.status === "hold" && b.expires_at > new Date();

  async function pay() {
    "use server";
    if (usesStripe()) notFound();
    requireSimulation("payments", "STRIPE_SECRET_KEY");
    const now = await getBooking(id);
    // Only the webhook confirms, so the simulated payment goes through the same door as a real one.
    if (now?.status === "hold" && now.expires_at > new Date()) await stripeWebhook(signedPaidEvent(id));
    redirect(`/${locale}/booking/${id}?paid=1`);
  }

  return (
    <div className="wrap max-w-2xl pt-12">
      <h1 className="title">{t.simulated.checkoutTitle}</h1>
      <p className="notice mt-6"><strong>{t.simulated.label}.</strong> {t.simulated.payment}</p>
      <p className="mt-6 text-lg">{open ? t.simulated.checkoutText : t.simulated.closed}</p>
      <div className="mt-6 flex flex-wrap items-center gap-6">
        {open && <form action={pay}><button className="btn">{fill(t.simulated.payNow, { price: money(b.total_vnd, locale) })}</button></form>}
        <Link href={`/${locale}/booking/${id}`} className="link py-2">{t.simulated.back}</Link>
      </div>
    </div>
  );
}
