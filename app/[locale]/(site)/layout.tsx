import Link from "next/link";
import { LanguageLink } from "@/components/LanguageLink";
import { getDict } from "@/lib/i18n";

const photos = [
  ["Foggy_pine_(Unsplash).jpg", "Vadim Sherbakov", "CC0"],
  ["Hotel_bedroom_windows_(Unsplash).jpg", "Markus Spiske", "CC0"],
  ["Barcelona,_Spain_(Unsplash_cVAEJL4rq8Y).jpg", "Toa Heftiba", "CC0"],
  ["Bedroom_king_size.jpg", "IFERREIRO", "CC BY-SA 3.0"],
  ["Bedroom_twin_beds.jpg", "IFERREIRO", "CC BY-SA 3.0"],
  ["Mansarda_(Simon_Lee).jpg", "Simon Lee", "CC BY-SA 2.0"],
  ["Vietnam_-_panoramio_(88).jpg", "Андрей Бобровский", "CC BY 3.0"],
  ["2025-03-20_Pine_forest_on_Mtatsminda_Range_in_fog.jpg", "Yuri Samoylov", "CC BY-SA 4.0"],
];

export default async function SiteLayout({ children, params }: LayoutProps<"/[locale]">) {
  const { locale } = await params;
  const t = getDict(locale);
  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-20 focus:bg-white focus:p-3">
        {t.nav.skip}
      </a>
      <header className="wrap flex flex-wrap items-center justify-between gap-x-8 py-3">
        <Link href={`/${locale}`} aria-label={t.nav.home} className="pt-1 font-display text-2xl font-semibold sm:mr-auto">
          Dốc Sương
        </Link>
        <nav className="flex gap-x-6 max-sm:order-last max-sm:w-full sm:gap-x-8">
          <Link className="py-2 hover:underline" href={`/${locale}/rooms`}>{t.nav.rooms}</Link>
          <Link className="py-2 hover:underline" href={`/${locale}/amenities`}>{t.nav.amenities}</Link>
          <Link className="py-2 hover:underline" href={`/${locale}/contact`}>{t.nav.contact}</Link>
        </nav>
        <LanguageLink locale={locale} text={t.nav.language} label={t.nav.languageLabel} />
      </header>
      <main id="main" className="grow">{children}</main>
      <footer className="mt-24 bg-pine text-white">
        <div className="wrap flex flex-col justify-between gap-6 py-10 md:flex-row">
          <div>
            <p className="font-display text-xl">{t.footer.address}</p>
            <p className="mt-2 max-w-[60ch] text-[#c9d9d3]">{t.footer.demo}</p>
            <details className="mt-3 max-w-[60ch] text-sm text-[#c9d9d3]">
              <summary className="cursor-pointer py-2">{t.footer.photos}</summary>
              <ul>
                {photos.map(([file, author, license]) => (
                  <li key={file}>
                    <a className="underline" href={`https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file)}`}>{author}</a>, {license}
                  </li>
                ))}
              </ul>
            </details>
          </div>
          <Link href={`/${locale}/admin`} className="self-start py-2 underline underline-offset-4">{t.footer.staff}</Link>
        </div>
      </footer>
    </div>
  );
}
