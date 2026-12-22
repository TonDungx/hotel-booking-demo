import Link from "next/link";
import { LanguageLink } from "@/components/LanguageLink";
import { getDict } from "@/lib/i18n";

export default async function SiteLayout({ children, params }: LayoutProps<"/[locale]">) {
  const { locale } = await params;
  const t = getDict(locale);
  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-20 focus:bg-white focus:p-3">
        {t.nav.skip}
      </a>
      <header className="wrap flex flex-wrap items-center justify-between gap-x-8 py-3">
        <Link href={`/${locale}`} aria-label={t.nav.home} className="pt-1 font-display text-2xl font-semibold">
          Dốc Sương
        </Link>
        <nav className="flex flex-wrap gap-x-5 sm:gap-x-8">
          <Link className="py-2 hover:underline" href={`/${locale}/rooms`}>{t.nav.rooms}</Link>
          <Link className="py-2 hover:underline" href={`/${locale}/amenities`}>{t.nav.amenities}</Link>
          <Link className="py-2 hover:underline" href={`/${locale}/contact`}>{t.nav.contact}</Link>
          <LanguageLink locale={locale} text={t.nav.language} label={t.nav.languageLabel} />
        </nav>
      </header>
      <main id="main" className="grow">{children}</main>
      <footer className="mt-24 bg-pine text-white">
        <div className="wrap flex flex-col justify-between gap-6 py-10 md:flex-row">
          <div>
            <p className="font-display text-xl">{t.footer.address}</p>
            <p className="mt-2 max-w-[60ch] text-[#c9d9d3]">{t.footer.demo}</p>
          </div>
          <Link href={`/${locale}/admin`} className="self-start py-2 underline underline-offset-4">{t.footer.staff}</Link>
        </div>
      </footer>
    </div>
  );
}
