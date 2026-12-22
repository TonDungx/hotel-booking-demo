import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BookForm } from "@/components/BookForm";
import { getType, roomBoard } from "@/lib/booking";
import { usesStripe } from "@/lib/config";
import { readStay } from "@/lib/dates";
import { fill, money, pick } from "@/lib/format";
import { getDict } from "@/lib/i18n";
import { alternates } from "@/lib/seo";

export async function generateMetadata({ params }: PageProps<"/[locale]/rooms/[slug]">): Promise<Metadata> {
  const { locale, slug } = await params;
  const type = await getType(slug);
  if (!type) return {};
  return {
    title: pick(type, "name", locale), description: pick(type, "description", locale),
    alternates: alternates(locale, `/rooms/${slug}`), openGraph: { images: [type.image] },
  };
}

export default async function Room({ params, searchParams }: PageProps<"/[locale]/rooms/[slug]">) {
  const { locale, slug } = await params;
  const type = await getType(slug);
  if (!type) notFound();
  const t = getDict(locale);
  const stay = readStay(await searchParams);
  const wanted = stay.guests;
  stay.guests = Math.min(wanted, type.max_guests);

  return (
    <div className="wrap grid gap-x-14 gap-y-8 pt-6 lg:grid-cols-[1.35fr_1fr]">
      <div>
        <Image src={type.image} alt="" width={1200} height={800} preload fetchPriority="high" quality={60} sizes="(min-width: 1024px) 690px, 100vw" className="aspect-3/2 w-full rounded-sm object-cover" />
        <h1 className="title mt-8">{pick(type, "name", locale)}</h1>
        <p className="mt-2 text-xl font-semibold">{fill(t.rooms.from, { price: money(type.price_vnd, locale) })}</p>
        <p className="mt-5 max-w-[62ch] text-lg">{pick(type, "description", locale)}</p>
        <ul className="mt-6 max-w-md">
          {[pick(type, "beds", locale), fill(t.rooms.size, { n: type.size_m2 }), fill(t.rooms.upTo, { n: type.max_guests })].map((x) => (
            <li key={x} className="border-t border-line py-3">{x}</li>
          ))}
        </ul>
      </div>
      <div className="lg:sticky lg:top-6 lg:self-start">
        {stay.replaced && <p className="notice mb-4" data-testid="replaced">{t.stay.replaced}</p>}
        {wanted > type.max_guests && (
          <p className="notice mb-4" data-testid="too-many">
            {fill(t.rooms.tooMany, { name: pick(type, "name", locale), max: type.max_guests, n: wanted })}{" "}
            <Link className="link" href={`/${locale}/rooms?in=${stay.checkIn}&out=${stay.checkOut}&guests=${wanted}`}>{fill(t.rooms.fitting, { n: wanted })}</Link>
          </p>
        )}
        <BookForm
          locale={locale} slug={slug} price={type.price_vnd} maxGuests={type.max_guests}
          t={t.book} tStay={t.stay} tRooms={t.rooms} initial={stay}
          initialRooms={await roomBoard(stay.checkIn, stay.checkOut)}
          simulated={usesStripe() ? undefined : `${t.simulated.label}. ${t.simulated.payment}`}
        />
      </div>
    </div>
  );
}
