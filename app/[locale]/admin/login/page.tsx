import type { Metadata } from "next";
import Link from "next/link";
import { usesSupabaseAuth } from "@/lib/config";
import { getDict } from "@/lib/i18n";
import { signIn } from "../actions";

export async function generateMetadata({ params }: PageProps<"/[locale]/admin/login">): Promise<Metadata> {
  return { title: getDict((await params).locale).admin.login.heading, robots: { index: false } };
}

export default async function Login({ params, searchParams }: PageProps<"/[locale]/admin/login">) {
  const { locale } = await params;
  const dict = getDict(locale);
  const t = dict.admin.login;
  const real = usesSupabaseAuth();
  const roles = [["reception", t.tryReception, t.receptionText], ["manager", t.tryManager, t.managerText]].slice(
    0, real ? (process.env.DEMO_RECEPTION_EMAIL ? 1 : 0) : 2,
  );

  return (
    <main className="wrap max-w-xl py-12">
      <Link href={`/${locale}`} className="font-display text-2xl font-semibold">Dốc Sương</Link>
      <h1 className="title mt-10">{t.heading}</h1>
      {(await searchParams).failed && <p role="alert" className="notice mt-6">{t.failed}</p>}

      {real && (
        <form action={signIn} className="mt-6 space-y-4">
          <input type="hidden" name="locale" value={locale} />
          <label className="block"><span className="label">{t.email}</span><input className="field" type="email" name="email" autoComplete="username" required /></label>
          <label className="block"><span className="label">{t.password}</span><input className="field" type="password" name="password" autoComplete="current-password" required /></label>
          <button className="btn">{t.submit}</button>
        </form>
      )}

      {!real && <p className="notice mt-6"><strong>{dict.simulated.label}.</strong> {dict.simulated.signIn}</p>}
      <div className="mt-8 space-y-6">
        {roles.map(([as, label, text]) => (
          <form key={as} action={signIn} className="border-t border-line pt-6">
            <input type="hidden" name="locale" value={locale} />
            <p className="mb-3">{text}</p>
            <button name="as" value={as} className="btn w-full sm:w-auto">{label}</button>
          </form>
        ))}
      </div>
      <p className="mt-8 text-moss">{t.reset}</p>
    </main>
  );
}
