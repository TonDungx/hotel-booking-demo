// Takes screenshots of a running app: node scripts/screenshots.mjs <folder> [name filter]
// VIEWPORT=1 captures the first screen only.
// PW_CHANNEL=chrome uses the installed Chrome instead of the browser Playwright downloads.
import { mkdirSync } from "node:fs";
import { chromium } from "@playwright/test";

const [dir = "docs/screenshots", only = ""] = process.argv.slice(2);
const base = "http://localhost:3101";
mkdirSync(dir, { recursive: true });
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL });
const later = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

for (const width of [375, 1440]) {
  const page = await browser.newPage({ locale: "vi-VN", viewport: { width, height: width === 375 ? 812 : 900 } });
  page.on("console", (m) => m.type() === "error" && console.log("console error:", page.url(), m.text()));
  page.on("pageerror", (e) => console.log("page error:", page.url(), e.message));
  const shot = async (name, path) => {
    if (path) await page.goto(base + path, { waitUntil: "networkidle" });
    if (only && !name.includes(only)) return;
    // Scroll once so lazy images load.
    await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 600) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)); } scrollTo(0, 0); });
    await page.waitForTimeout(700);
    const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (extra > 0) console.log(`${name} ${width}: ${extra}px wider than the screen`);
    await page.screenshot({ path: `${dir}/${name}-${width}.png`, fullPage: !process.env.VIEWPORT });
  };
  await shot("home", "/vi");
  await shot("home-en", "/en");
  await shot("rooms", "/vi/rooms");
  await shot("room", `/vi/rooms/pine-veranda?in=${later(50)}&out=${later(52)}&guests=2`);
  await shot("amenities", "/vi/amenities");
  await shot("contact", "/en/contact");
  await shot("not-found", "/vi/khong-co");
  await page.goto(`${base}/vi/rooms/pine-veranda?in=${later(50)}&out=${later(52)}&guests=2`);
  await page.fill("[name=email]", "khach@example.com");
  await page.click("form button:not([type=button])");
  await page.waitForURL("**/booking/**");
  await page.waitForTimeout(1200);
  await shot("booking-hold");
  await page.click("a[href*='/checkout/']");
  await page.waitForURL("**/checkout/**");
  await shot("checkout");
  await page.click("main form button");
  await page.waitForURL("**/booking/**");
  await shot("booking-confirmed");
  await page.click("a[href$='/email']");
  await page.waitForURL("**/email");
  await shot("email");
  await shot("login", "/vi/admin/login");
  await page.click("button[value=manager]");
  await page.waitForURL("**/admin");
  await shot("admin-calendar");
  await shot("admin-bookings", "/vi/admin/bookings");
  await shot("admin-rooms", "/vi/admin/rooms");
  await page.close();
}
await browser.close();
