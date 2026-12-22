import type { Metadata, Viewport } from "next";
import { Be_Vietnam_Pro, Josefin_Sans } from "next/font/google";
import { appUrl } from "@/lib/config";
import { getDict, locales } from "@/lib/i18n";
import "../globals.css";

const josefin = Josefin_Sans({ subsets: ["vietnamese", "latin"], weight: "600", variable: "--font-josefin" });
const be = Be_Vietnam_Pro({ subsets: ["vietnamese", "latin"], weight: ["400", "600"], variable: "--font-be" });

export const dynamicParams = false;
export const generateStaticParams = () => locales.map((locale) => ({ locale }));

export const viewport: Viewport = { themeColor: "#16352c" };

export async function generateMetadata({ params }: LayoutProps<"/[locale]">): Promise<Metadata> {
  const { locale } = await params;
  const { meta } = getDict(locale);
  return {
    metadataBase: new URL(appUrl),
    title: { default: meta.title, template: "%s | Dốc Sương" },
    description: meta.description,
    openGraph: { siteName: "Dốc Sương", locale: locale === "vi" ? "vi_VN" : "en_US", type: "website", images: ["/images/fog.jpg"] },
  };
}

export default async function RootLayout({ children, params }: LayoutProps<"/[locale]">) {
  const { locale } = await params;
  return (
    <html lang={locale} className={`${josefin.variable} ${be.variable}`}>
      <body>{children}</body>
    </html>
  );
}
