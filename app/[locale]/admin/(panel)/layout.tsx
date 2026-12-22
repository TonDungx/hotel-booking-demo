import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { LanguageLink } from "@/components/LanguageLink";
import { getStaff } from "@/lib/auth";
import { usesSupabaseAuth } from "@/lib/config";
import { getDict } from "@/lib/i18n";
import { signOut } from "../actions";

export async function generateMetadata({ params }: LayoutProps<"/[locale]/admin">): Promise<Metadata> {
  return { title: getDict((await params).locale).admin.title, robots: { index: false } };
}

export default async function AdminLayout({ children, params }: LayoutProps<"/[locale]/admin">) {
  const { locale } = await params;
  const staff = await getStaff();
  if (!staff) redirect(`/${locale}/admin/login?failed=1`);
  const dict = getDict(locale);
  const t = dict.admin;
  const link = "py-2 hover:underline";
  return (
    <>
      <header className="bg-pine text-white">
        <div className="wrap flex flex-wrap items-center gap-x-7 py-3">
          <Link href={`/${locale}`} className="pt-1 font-display text-xl font-semibold">Dốc Sương</Link>
          <nav className="flex flex-wrap gap-x-6 max-md:order-last max-md:w-full">
            <Link className={link} href={`/${locale}/admin`}>{t.calendar}</Link>
            <Link className={link} href={`/${locale}/admin/bookings`}>{t.bookings}</Link>
            <Link className={link} href={`/${locale}/admin/rooms`}>{t.content}</Link>
          </nav>
          <div className="ml-auto flex items-center gap-x-5">
            <LanguageLink locale={locale} text={locale === "vi" ? "EN" : "VI"} label={dict.nav.languageLabel} />
            <form action={signOut}>
              <input type="hidden" name="locale" value={locale} />
              <button className={`${link} cursor-pointer`}>{t.signOut}</button>
            </form>
          </div>
        </div>
      </header>
      <main className="wrap pt-6 pb-20">
        <p className="mb-5 text-sm text-moss" data-testid="role">
          {t[staff.role]}{!usesSupabaseAuth() && `. ${dict.simulated.label}: ${dict.simulated.signIn}`}
        </p>
        {staff.role !== "manager" && <p className="notice mb-6 text-sm">{t.managerOnly}</p>}
        {children}
      </main>
    </>
  );
}
