"use client";
import { usePathname } from "next/navigation";

export function LanguageLink({ locale, text, label }: { locale: string; text: string; label: string }) {
  const other = locale === "vi" ? "en" : "vi";
  const path = usePathname().replace(/^\/(vi|en)/, `/${other}`);
  return (
    <a
      href={path}
      hrefLang={other}
      lang={other}
      aria-label={label}
      className="py-2 hover:underline"
      onClick={(e) => (e.currentTarget.href = path + location.search)}
    >
      {text}
    </a>
  );
}
