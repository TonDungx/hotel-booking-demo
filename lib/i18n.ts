import en from "@/messages/en.json";
import vi from "@/messages/vi.json";

export const locales = ["vi", "en"] as const;
export type Locale = (typeof locales)[number];
export type Dict = typeof vi;
const dicts: Record<Locale, Dict> = { vi, en };

export const isLocale = (v: unknown): v is Locale => locales.includes(v as Locale);
export const getDict = (locale: string) => dicts[isLocale(locale) ? locale : "vi"];

/** fill("{n} đêm", { n: 2 }) */
export const fill = (s: string, vars: Record<string, string | number>) =>
  s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ""));

export const money = (v: number, locale: string) =>
  locale === "vi" ? `${v.toLocaleString("vi-VN")} đ` : `${v.toLocaleString("en-US")} VND`;

export const showDate = (d: string, locale: string) =>
  new Date(d).toLocaleDateString(locale === "vi" ? "vi-VN" : "en-GB", {
    weekday: "short", day: "numeric", month: locale === "vi" ? "numeric" : "short", year: "numeric", timeZone: "UTC",
  });

/** Picks name_vi / name_en and so on. */
export const pick = <K extends string>(row: Record<`${K}_vi` | `${K}_en`, string>, key: K, locale: string) =>
  row[`${key}_${locale === "en" ? "en" : "vi"}`];
