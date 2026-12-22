import { expect, test, type Page } from "@playwright/test";
import { addDays, today } from "../../lib/dates";
import { signedPaidEvent } from "../../lib/payments";

// Seeded stays end within about 45 days, so later dates are always free.
const day = (n: number) => addDays(today(), n);

async function hold(page: Page, from: number, nights: number, slug = "garden") {
  await page.goto(`/en/rooms/${slug}?in=${day(from)}&out=${day(from + nights)}&guests=2`);
  await page.getByLabel("Your email").fill("guest@example.com");
  await page.getByRole("button", { name: "Hold this room" }).click();
  await page.waitForURL(/\/en\/booking\/[0-9a-f-]{36}$/);
  return page.url().split("/").pop()!;
}
const enter = async (page: Page, role: "receptionist" | "manager") => {
  await page.goto("/en/admin/login");
  await page.getByRole("button", { name: `Enter as ${role}` }).click();
  await page.waitForURL("**/en/admin");
};
const send = async (page: Page, req: Request) =>
  page.request.post("/api/stripe/webhook", { data: await req.text(), headers: { "stripe-signature": req.headers.get("stripe-signature")! } });

test("a guest books in Vietnamese, from the key board to the confirmation email", async ({ page }) => {
  await page.goto("/vi");
  await page.getByLabel("Nhận phòng").fill(day(60));
  await page.getByLabel("Trả phòng").fill(day(62));
  await expect(page.getByTestId("board-summary")).toContainText("Còn 20 trên 20 phòng");
  await page.getByRole("button", { name: "Xem phòng trống" }).click();
  await page.getByRole("link", { name: "Xem Phòng Áp Mái" }).click();
  await expect(page.getByTestId("total")).toHaveText("6.800.000 đ");
  await page.getByLabel("Email của bạn").fill("khach@example.com");
  await page.getByRole("button", { name: "Giữ phòng" }).click();

  await expect(page.getByRole("heading", { name: "Phòng đang được giữ cho bạn" })).toBeVisible();
  await expect(page.getByTestId("countdown")).toHaveText(/^3[45]:\d\d$/);
  await page.getByRole("link", { name: "Trả 6.800.000 đ" }).click();
  await expect(page.getByText("Giả lập (simulated)")).toBeVisible();
  await page.getByRole("button", { name: "Trả 6.800.000 đ (giả lập)" }).click();

  await expect(page.getByRole("heading", { name: "Đặt phòng thành công" })).toBeVisible();
  await page.getByRole("link", { name: "Xem email xác nhận" }).click();
  await expect(page.frameLocator("iframe").getByText("Hẹn gặp bạn ở Đà Lạt")).toBeVisible();

  // The key is gone from the board for those nights.
  const board = await (await page.request.get(`/api/availability?in=${day(60)}&out=${day(62)}`)).json();
  expect(board.filter((r: { free: boolean }) => !r.free)).toHaveLength(1);
});

test("changing the amount in the request does not change the price", async ({ page }) => {
  await page.goto(`/en/rooms/garden?in=${day(70)}&out=${day(72)}&guests=2`);
  await page.getByLabel("Your email").fill("cheap@example.com");
  await page.locator("form").evaluate((form) => {
    for (const name of ["total", "total_vnd", "price", "price_vnd", "amount"]) {
      const input = Object.assign(document.createElement("input"), { type: "hidden", name, value: "1000" });
      form.append(input);
    }
  });
  const [request] = await Promise.all([
    page.waitForRequest((r) => r.method() === "POST"),
    page.getByRole("button", { name: "Hold this room" }).click(),
  ]);
  expect(request.postData()).toContain("total_vnd"); // the tampered fields really were sent
  await expect(page.getByRole("link", { name: "Pay 2,300,000 VND" })).toBeVisible();
});

test("typing the thank-you address does not confirm a booking", async ({ page }) => {
  const id = await hold(page, 80, 1);
  await page.goto(`/en/booking/${id}?paid=1`);
  await expect(page.locator("[data-status]")).toHaveAttribute("data-status", "hold");
});

test("webhook over HTTP: forged is refused, repeated confirms once", async ({ page }) => {
  const id = await hold(page, 85, 1);
  expect((await send(page, signedPaidEvent(id, { secret: "whsec_forged" }))).status()).toBe(400);
  await page.reload();
  await expect(page.locator("[data-status]")).toHaveAttribute("data-status", "hold");
  const results = [];
  for (let i = 0; i < 3; i++) results.push((await (await send(page, signedPaidEvent(id, { eventId: "evt_http" }))).json()).result);
  expect(results).toEqual(["confirmed", "duplicate", "duplicate"]);
  // The open page picks it up by itself.
  await expect(page.getByRole("heading", { name: "Your room is booked" })).toBeVisible({ timeout: 15_000 });
});

test("only a manager can refund, even when the API is called directly", async ({ page }) => {
  const id = await hold(page, 90, 1);
  await send(page, signedPaidEvent(id));
  const refund = () => page.request.post("/api/admin/refund", { data: { bookingId: id } });

  expect((await refund()).status()).toBe(401);
  await page.context().addCookies([{ name: "demo_staff", value: `00000000-0000-4000-8000-000000000002.${Date.now() + 1e7}.${"0".repeat(64)}`, url: "http://localhost:3101" }]);
  expect((await refund()).status()).toBe(401); // forged cookie

  await enter(page, "receptionist");
  expect((await refund()).status()).toBe(403);
  await page.goto("/en/admin/bookings");
  await expect(page.locator(`[data-id="${id}"]`)).toContainText("Confirmed");
  await expect(page.getByRole("button", { name: "Refund" })).toHaveCount(0);

  await page.getByRole("button", { name: "Sign out" }).click();
  await enter(page, "manager");
  await page.goto("/en/admin/bookings");
  page.on("dialog", (d) => d.accept());
  await page.locator(`[data-id="${id}"]`).getByRole("button", { name: "Refund" }).click();
  await expect(page.locator(`[data-id="${id}"]`)).toContainText("Refunded");
  expect((await refund()).status()).toBe(409);
  await page.goto(`/en/booking/${id}`);
  await expect(page.getByRole("heading", { name: "This booking was refunded" })).toBeVisible();
});

test("a manager changes a price and guests see it; a receptionist cannot", async ({ page }) => {
  await enter(page, "receptionist");
  await page.goto("/en/admin/rooms");
  await expect(page.getByRole("button", { name: "Save changes" })).toHaveCount(0);
  await page.getByRole("button", { name: "Sign out" }).click();

  await enter(page, "manager");
  await page.goto("/en/admin/rooms");
  const form = page.getByTestId("edit-family");
  await form.getByLabel("Price a night (VND)").fill("2450000");
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(form.getByRole("status")).toHaveText("Changes saved.");
  await expect(form.getByLabel("Price a night (VND)")).toHaveValue("2450000");
  await page.goto("/en/rooms/family");
  await expect(page.getByText("2,450,000 VND a night")).toBeVisible();
});

test("the calendar shows a week of stays", async ({ page }) => {
  await enter(page, "receptionist");
  await expect(page.locator("[data-testid^=row-]")).toHaveCount(20);
  await expect(page.locator("[data-testid^=row-]").getByText("@example.com").first()).toBeVisible();
  await page.getByRole("link", { name: "Next week" }).click();
  await expect(page).toHaveURL(/week=/);
});

test("admin needs sign-in, unknown pages are 404, languages switch", async ({ page }) => {
  await page.goto("/en/admin/bookings");
  await expect(page).toHaveURL(/\/en\/admin\/login$/);
  expect((await page.goto("/en/nothing-here"))!.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "There is no such page" })).toBeVisible();
  expect((await page.goto(`/en/booking/${crypto.randomUUID()}`))!.status()).toBe(404);
  await page.goto("/en/rooms/attic?guests=3");
  await page.getByRole("link", { name: "Chuyển sang tiếng Việt" }).click();
  await expect(page).toHaveURL(/\/vi\/rooms\/attic\?guests=3$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "vi");
});

test("the daily reset needs its secret and restores the sample data", async ({ page }) => {
  expect((await page.request.get("/api/cron/reset")).status()).toBe(401);
  expect((await page.request.get("/api/cron/reset", { headers: { authorization: "Bearer e2e-cron" } })).status()).toBe(200);
  await page.goto("/en/rooms/family");
  await expect(page.getByText("2,300,000 VND a night")).toBeVisible();
});
