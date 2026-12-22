import type { Metadata } from "next";
import Image from "next/image";
import { getDict } from "@/lib/i18n";
import { alternates } from "@/lib/seo";

export async function generateMetadata({ params }: PageProps<"/[locale]/contact">): Promise<Metadata> {
  const { locale } = await params;
  const { contact: t } = getDict(locale);
  return { title: t.title, description: `${t.heading}. ${t.airport}`, alternates: alternates(locale, "/contact") };
}

export default async function Contact({ params }: PageProps<"/[locale]/contact">) {
  const t = getDict((await params).locale).contact;
  return (
    <div className="wrap grid items-start gap-12 pt-10 lg:grid-cols-2 lg:gap-16">
      <div>
        <h1 className="title">{t.heading}</h1>
        <dl className="mt-8">
          {[[t.address, t.addressText], [t.phone, t.phoneText], [t.email, "xinchao@docsuong.example"], [t.hours, t.hoursText]].map(([k, v]) => (
            <div key={k} className="grid gap-x-6 border-t border-line py-4 sm:grid-cols-[9rem_1fr]">
              <dt className="text-moss">{k}</dt>
              <dd className="font-semibold wrap-anywhere">{v}</dd>
            </div>
          ))}
        </dl>
        <h2 className="mt-10 text-2xl">{t.airportHeading}</h2>
        <p className="mt-2 max-w-[60ch]">{t.airport}</p>
        <h2 className="mt-8 text-2xl">{t.carHeading}</h2>
        <p className="mt-2 max-w-[60ch]">{t.car}</p>
      </div>
      <Image src="/images/pines.jpg" alt="" width={1000} height={750} preload quality={60} sizes="(min-width: 1024px) 590px, 100vw" className="w-full rounded-sm" />
    </div>
  );
}
