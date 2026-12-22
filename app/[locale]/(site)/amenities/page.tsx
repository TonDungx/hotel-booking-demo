import type { Metadata } from "next";
import Image from "next/image";
import { getDict } from "@/lib/i18n";
import { alternates } from "@/lib/seo";

export async function generateMetadata({ params }: PageProps<"/[locale]/amenities">): Promise<Metadata> {
  const { locale } = await params;
  const { amenities: t } = getDict(locale);
  return { title: t.title, description: `${t.heading}. ${t.intro}`, alternates: alternates(locale, "/amenities") };
}

export default async function Amenities({ params }: PageProps<"/[locale]/amenities">) {
  const t = getDict((await params).locale).amenities;
  return (
    <div className="wrap pt-10">
      <h1 className="title">{t.heading}</h1>
      <p className="mt-3 text-lg">{t.intro}</p>
      <div className="mt-10 grid items-start gap-12 lg:grid-cols-[1.4fr_1fr]">
        <dl>
          {t.schedule.map((a) => (
            <div key={a.name} className="grid gap-x-8 border-t border-line py-6 sm:grid-cols-[10rem_1fr]">
              <dt className="font-display text-xl font-semibold text-moss">{a.time}</dt>
              <dd>
                <h2 className="text-2xl">{a.name}</h2>
                <p className="mt-1 max-w-[58ch]">{a.text}</p>
              </dd>
            </div>
          ))}
        </dl>
        <Image src="/images/breakfast.jpg" alt="" width={900} height={600} quality={60} sizes="(min-width: 1024px) 480px, 100vw" className="aspect-4/5 w-full rounded-sm object-cover max-lg:aspect-3/2" />
      </div>
      <h2 className="subtitle mt-16">{t.goodHeading}</h2>
      <ul className="mt-6 grid gap-x-12 gap-y-4 md:grid-cols-2">
        {t.good.map((x) => <li key={x} className="max-w-[60ch] border-t border-line pt-4">{x}</li>)}
      </ul>
    </div>
  );
}
