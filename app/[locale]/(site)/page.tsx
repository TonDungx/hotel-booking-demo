import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { KeyBoard } from "@/components/KeyBoard";
import { listTypes, roomBoard } from "@/lib/booking";
import { appUrl } from "@/lib/config";
import { readStay } from "@/lib/dates";
import { fill, money, pick } from "@/lib/format";
import { getDict } from "@/lib/i18n";
import { alternates } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: PageProps<"/[locale]">): Promise<Metadata> {
  return { alternates: alternates((await params).locale) };
}

export default async function Home({ params }: PageProps<"/[locale]">) {
  const { locale } = await params;
  const t = getDict(locale);
  const stay = readStay({});
  const [types, rooms] = await Promise.all([listTypes(), roomBoard(stay.checkIn, stay.checkOut)]);

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Hotel",
    name: "Dốc Sương",
    description: t.meta.description,
    url: `${appUrl}/${locale}`,
    image: `${appUrl}/images/fog.jpg`,
    numberOfRooms: rooms.length,
    checkinTime: "14:00",
    checkoutTime: "12:00",
    priceRange: `${money(types[0].price_vnd, locale)} – ${money(types.at(-1)!.price_vnd, locale)}`,
    address: { "@type": "PostalAddress", addressLocality: "Đà Lạt", addressRegion: "Lâm Đồng", addressCountry: "VN" },
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />

      <section className="relative isolate">
        <div className="absolute inset-0 -z-10 h-[430px] overflow-hidden lg:h-[calc(100%-72px)]">
          <Image src="/images/fog.jpg" alt="" fill preload fetchPriority="high" quality={60} sizes="100vw" className="object-cover" />
          <div className="absolute inset-0 bg-linear-to-t from-pine/85 via-pine/45 to-pine/10" />
        </div>
        <div className="wrap grid gap-x-16 pt-24 lg:grid-cols-[1fr_500px] lg:pt-16">
          <div className="pb-8 text-white lg:self-end lg:pb-40">
            <h1 className="title lg:text-[4.1rem]">{t.home.heading}</h1>
            <p className="mt-4 max-w-[46ch] text-lg">{t.home.intro}</p>
          </div>
          <KeyBoard
            locale={locale} t={t.board} tStay={t.stay} initial={stay} initialRooms={rooms}
            types={types.toReversed().map((x) => ({ slug: x.slug, name: pick(x, "name", locale) }))}
          />
        </div>
      </section>

      <section className="wrap pt-20">
        <h2 className="subtitle max-w-[24ch]">{t.home.roomsHeading}</h2>
        <ul className="mt-10 grid gap-x-10 gap-y-12 md:grid-cols-2">
          {types.map((x) => (
            <li key={x.id} className="md:even:translate-y-16">
              <Link href={`/${locale}/rooms/${x.slug}`} className="group block">
                <Image src={x.image} alt="" width={900} height={600} quality={60} sizes="(min-width: 768px) 580px, 100vw" className="aspect-3/2 w-full rounded-sm object-cover" />
                <h3 className="mt-4 text-2xl group-hover:underline">{pick(x, "name", locale)}</h3>
                <p>{fill(t.rooms.from, { price: money(x.price_vnd, locale) })}</p>
              </Link>
            </li>
          ))}
        </ul>
        <Link href={`/${locale}/rooms`} className="btn btn-quiet mt-10 md:mt-24">{t.home.allRooms}</Link>
      </section>

      <section className="wrap grid items-start gap-10 pt-24 lg:grid-cols-2 lg:gap-16">
        <Image src="/images/grounds.jpg" alt="" width={1000} height={667} quality={60} sizes="(min-width: 1024px) 590px, 100vw" className="w-full rounded-sm" />
        <div>
          <h2 className="subtitle">{t.home.dayHeading}</h2>
          <dl className="mt-6">
            {t.amenities.schedule.map((a) => (
              <div key={a.name} className="grid grid-cols-[8.5rem_1fr] border-t border-line py-3">
                <dt className="text-moss">{a.time}</dt>
                <dd className="font-semibold">{a.name}</dd>
              </div>
            ))}
          </dl>
          <Link href={`/${locale}/amenities`} className="link mt-4 inline-block py-2">{t.home.dayLink}</Link>
        </div>
      </section>
    </>
  );
}
