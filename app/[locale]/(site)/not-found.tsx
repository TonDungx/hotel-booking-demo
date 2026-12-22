import Link from "next/link";
import { locale as rootLocale } from "next/root-params";
import { getDict } from "@/lib/i18n";

export default async function NotFound() {
  const locale = (await rootLocale()) ?? "vi";
  const t = getDict(locale).notFound;
  return (
    <div className="wrap pt-16">
      <h1 className="title">{t.title}</h1>
      <p className="mt-4 text-lg">{t.text}</p>
      <Link href={`/${locale}`} className="btn mt-6">{t.home}</Link>
    </div>
  );
}
