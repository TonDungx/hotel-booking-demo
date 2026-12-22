import en from "@/messages/en.json";
import vi from "@/messages/vi.json";

export const locales = ["vi", "en"] as const;
export type Locale = (typeof locales)[number];
export type Dict = typeof vi;
const dicts: Record<Locale, Dict> = { vi, en };

export const isLocale = (v: unknown): v is Locale => locales.includes(v as Locale);
export const getDict = (locale: string) => dicts[isLocale(locale) ? locale : "vi"];
