import type { Metadata } from "next";
import { isLocale } from "./i18n";

/** Canonical and hreflang links for a page that exists in both languages. */
export const alternates = (locale: string, path = ""): Metadata["alternates"] => ({
  canonical: `/${isLocale(locale) ? locale : "vi"}${path}`,
  languages: { vi: `/vi${path}`, en: `/en${path}`, "x-default": `/vi${path}` },
});
