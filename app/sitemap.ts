import type { MetadataRoute } from "next";
import { listTypes } from "@/lib/booking";
import { appUrl } from "@/lib/config";
import { locales } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const paths = ["", "/rooms", "/amenities", "/contact", ...(await listTypes()).map((t) => `/rooms/${t.slug}`)];
  return paths.flatMap((path) =>
    locales.map((l) => ({
      url: `${appUrl}/${l}${path}`,
      alternates: { languages: { vi: `${appUrl}/vi${path}`, en: `${appUrl}/en${path}` } },
    })),
  );
}
