import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { SearchForm } from "@/components/SearchForm";
import { listTypes, roomBoard } from "@/lib/booking";
import { nightsBetween, readStay } from "@/lib/dates";
import { fill, money, pick, showDate } from "@/lib/format";
import { getDict } from "@/lib/i18n";
import { alternates } from "@/lib/seo";

export async function generateMetadata({ params }: PageProps<"/[locale]/rooms">): Promise<Metadata> {
  const { locale } = await params;
  return { title: getDict(locale).rooms.title, alternates: alternates(locale, "/rooms") };
}

export default async function Rooms({ params, searchParams }: PageProps<"/[locale]/rooms">) {
  const { locale } = await params;
  const t = getDict(locale);
  const stay = readStay(await searchParams);
  const [types, rooms] = await Promise.all([listTypes(), roomBoard(stay.checkIn, stay.checkOut)]);
  const query = `?in=${stay.checkIn}&out=${stay.checkOut}&guests=${stay.guests}`;

  return (
    <div className="wrap pt-10">
      <h1 className="title">{t.rooms.heading}</h1>
      <p className="mt-2 mb-6 text-moss">
        {fill(t.rooms.forDates, {
          in: showDate(stay.checkIn, locale), out: showDate(stay.checkOut, locale),
          n: nightsBetween(stay.checkIn, stay.checkOut), g: stay.guests,
        })}
      </p>
      {stay.replaced && <p className="notice mb-6 max-w-[70ch]" data-testid="replaced">{t.stay.replaced}</p>}
      <SearchForm key={query} t={t.stay} initial={stay} />

      <ul className="mt-12 space-y-12">
        {types.map((x, i) => {
          const free = rooms.filter((r) => r.slug === x.slug && r.free).length;
          const fits = stay.guests <= x.max_guests;
          const name = pick(x, "name", locale);
          return (
            <li key={x.id} className="grid gap-x-12 gap-y-5 border-t border-line pt-8 md:grid-cols-[1.15fr_1fr]" data-testid={`type-${x.slug}`}>
              <Image src={x.image} alt="" width={900} height={600} quality={60} loading={i === 0 ? "eager" : "lazy"} sizes="(min-width: 768px) 640px, 100vw" className="aspect-3/2 w-full rounded-sm object-cover" />
              <div className="self-center">
                <h2 className="subtitle">{name}</h2>
                <p className="mt-3 max-w-[56ch]">{pick(x, "description", locale)}</p>
                <ul className="mt-4 text-moss">
                  <li>{pick(x, "beds", locale)}</li>
                  <li>{fill(t.rooms.size, { n: x.size_m2 })}</li>
                  <li>{fill(t.rooms.upTo, { n: x.max_guests })}</li>
                </ul>
                <p className="mt-5 text-xl font-semibold">{fill(t.rooms.from, { price: money(x.price_vnd, locale) })}</p>
                <p className={fits && free ? "" : "text-moss"}>
                  {!fits ? fill(t.rooms.tooSmall, { n: stay.guests }) : free ? fill(t.rooms.available, { n: free }) : t.rooms.soldOut}
                </p>
                <Link href={`/${locale}/rooms/${x.slug}${query}`} className={`btn mt-5 ${fits && free ? "" : "btn-quiet"}`}>
                  {fill(t.rooms.view, { name })}
                </Link>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
