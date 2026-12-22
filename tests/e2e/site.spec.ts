import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { addDays, today } from "../../lib/dates";
import { signedPaidEvent } from "../../lib/payments";

// Seeded stays end within about 45 days, so later dates are always free.
const day = (n: number) => addDays(today(), n);

async function sql(text: string, values: unknown[]) {
  const db = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL ?? "postgresql://postgres:demo@127.0.0.1:55432/hotel_test" });
  await db.connect();
  try {
    return await db.query(text, values);
  } finally {
    await db.end();
  }
}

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

// Each test is a guest at a different address, because one address may only have a few unpaid holds.
let guest = 0;
test.beforeEach(({ context }) => context.setExtraHTTPHeaders({ "x-forwarded-for": `203.0.113.${++guest}` }));

test("a guest books in Vietnamese, from the key board to the confirmation email", async ({ page }) => {
  await page.goto("/vi");
  await page.getByLabel("Nhận phòng").fill(day(60));
  await page.getByLabel("Trả phòng").fill(day(62));
  await expect(page.getByTestId("board-summary")).toContainText("Còn 20 trên 20 phòng");
  await page.getByRole("button", { name: "Tìm phòng" }).click();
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
  expect(await (await refund()).json()).toEqual({ status: "already_refunded" });
  await page.goto(`/en/booking/${id}`);
  await expect(page.getByRole("heading", { name: "This booking was refunded" })).toBeVisible();
});

test("sold out while the form is open: the form keeps its data and shows no rooms left", async ({ page }) => {
  await page.goto(`/vi/rooms/attic?in=${day(100)}&out=${day(102)}`);
  await page.getByLabel("Số khách").selectOption("3");
  await page.getByLabel("Email của bạn").fill("cham@example.com");
  await expect(page.getByTestId("free")).toHaveText("Còn 2 phòng");
  for (let i = 0; i < 2; i++)
    await sql("select create_hold((select id from room_types where slug = 'attic'), $1, $2, 'nhanh@example.com')", [day(100), day(102)]);

  await page.getByRole("button", { name: "Giữ phòng" }).click();
  await expect(page.locator("form [role=alert]")).toContainText("Vừa hết phòng");
  await expect(page.getByLabel("Email của bạn")).toHaveValue("cham@example.com");
  await expect(page.getByLabel("Số khách")).toHaveValue("3");
  await expect(page.getByTestId("free")).toHaveText("Hết phòng cho ngày này");

  // Another date works straight away, and the server gets the three guests the form shows.
  await page.getByLabel("Trả phòng").fill(day(105));
  await page.getByLabel("Nhận phòng").fill(day(103));
  await expect(page.locator("form [role=alert]")).toHaveCount(0);
  await page.getByRole("button", { name: "Giữ phòng" }).click();
  await page.waitForURL(/booking/);
  const { rows } = await sql("select guests, guest_email from bookings where id = $1", [page.url().split("/").pop()]);
  expect(rows[0]).toEqual({ guests: 3, guest_email: "cham@example.com" });
});

test("a page left open past the hold still picks up a late payment", async ({ page }) => {
  const id = await hold(page, 110, 1);
  await sql("update bookings set expires_at = now() where id = $1", [id]);
  await expect(page.getByRole("heading", { name: "The hold ran out" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("You have not been charged")).toHaveCount(0);
  await send(page, signedPaidEvent(id));
  await expect(page.getByRole("heading", { name: "Your room is booked" })).toBeVisible({ timeout: 30_000 });
});

test("the email button appears even when the email is written after the page says booked", async ({ page }) => {
  const id = await hold(page, 115, 1);
  await sql("update bookings set status = 'confirmed', payment_ref = 'sim_x' where id = $1", [id]);
  await expect(page.getByRole("heading", { name: "Your room is booked" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("link", { name: "View confirmation email" })).toHaveCount(0);
  await sql("insert into emails (booking_id, recipient, subject, html, status) values ($1, 'guest@example.com', 's', 'h', 'pending')", [id]);
  await page.getByRole("link", { name: "View confirmation email" }).click({ timeout: 15_000 });
  await expect(page.getByText("Sending to guest@example.com.")).toBeVisible();
  await sql("update emails set status = 'sent' where booking_id = $1", [id]);
  await expect(page.getByText("Sent to guest@example.com.")).toBeVisible({ timeout: 15_000 });
});

test("losing the connection while booking keeps the form and says so", async ({ page, context }) => {
  await page.goto(`/vi/rooms/attic?in=${day(120)}&out=${day(121)}`);
  await page.getByLabel("Số khách").selectOption("3");
  await page.getByLabel("Email của bạn").fill("mang@example.com");
  await context.setOffline(true);
  await page.getByRole("button", { name: "Giữ phòng" }).click();
  await expect(page.locator("form [role=alert]")).toContainText("chưa rõ phòng đã được giữ hay chưa");
  await expect(page.getByLabel("Email của bạn")).toHaveValue("mang@example.com");
  await expect(page.getByLabel("Số khách")).toHaveValue("3");
  await context.setOffline(false);
  await page.getByRole("button", { name: "Giữ phòng" }).click();
  await page.waitForURL(/booking/);
  await expect(page.getByRole("heading", { name: "Phòng đang được giữ cho bạn" })).toBeVisible();
});

test("the answer is lost after the room was held: pressing again opens that same hold", async ({ page }) => {
  await page.goto(`/en/rooms/attic?in=${day(130)}&out=${day(131)}`);
  await page.getByLabel("Your email").fill("lost@example.com");
  await page.route("**/rooms/attic**", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    await route.fetch({ maxRedirects: 0 }); // the server does its work
    await route.abort("connectionreset"); // and the browser never hears about it
  }, { times: 1 });
  const holds = () => sql("select id from bookings where guest_email = 'lost@example.com'", []);
  await page.getByRole("button", { name: "Hold this room" }).click();
  await expect(page.locator("form [role=alert]")).toContainText("cannot tell whether the room is held");
  expect((await holds()).rows).toHaveLength(1);

  await page.getByRole("button", { name: "Hold this room" }).click();
  await page.waitForURL(/booking/);
  expect((await holds()).rows).toEqual([{ id: page.url().split("/").pop() }]);

  // Coming back for a second room is a new booking.
  await page.goBack();
  await page.getByLabel("Your email").fill("lost@example.com");
  await page.getByRole("button", { name: "Hold this room" }).click();
  await page.waitForURL(/booking/);
  expect((await holds()).rows).toHaveLength(2);
});

test("too many unpaid rooms from one address: the form says what to do", async ({ page }) => {
  for (let i = 0; i < 5; i++) await hold(page, 140 + i, 1);
  await page.goto(`/en/rooms/garden?in=${day(150)}&out=${day(151)}`);
  await page.getByLabel("Your email").fill("many@example.com");
  await page.getByRole("button", { name: "Hold this room" }).click();
  await expect(page.locator("form [role=alert]")).toContainText("several rooms waiting for payment");
  await expect(page.getByLabel("Your email")).toHaveValue("many@example.com");
});

test("a receptionist sends a refused email again", async ({ page }) => {
  const id = await hold(page, 155, 1);
  await send(page, signedPaidEvent(id));
  await sql("update emails set status = 'failed' where booking_id = $1", [id]);
  await enter(page, "receptionist");
  await page.goto("/en/admin/bookings");
  const row = page.locator(`[data-id="${id}"]`);
  await row.getByRole("button", { name: "Send again" }).click();
  await expect(row).toContainText("Simulated");
  await expect(row.getByRole("button")).toHaveCount(0);

  // Another delivery is sending it at this moment.
  await sql("update emails set status = 'pending', claimed_at = now() where booking_id = $1", [id]);
  await page.reload();
  await row.getByRole("button", { name: "Send again" }).click();
  await expect(row.getByRole("alert")).toContainText("Wait 2 minutes");
});

test("the server stopped before the email was written: staff can send it", async ({ page }) => {
  const id = await hold(page, 161, 1);
  await send(page, signedPaidEvent(id));
  await sql("delete from emails where booking_id = $1", [id]);
  await enter(page, "receptionist");
  await page.goto("/en/admin/bookings");
  const row = page.locator(`[data-id="${id}"]`);
  await expect(row).toContainText("Not sent yet");
  await row.getByRole("button", { name: "Send again" }).click();
  await expect(row).toContainText("Simulated");
  await expect(row.getByRole("button")).toHaveCount(0);
  await expect(page.getByText("Not sent yet")).toHaveCount(0); // the sample stays never had an email
});

test("the bank rejected a refund: the guest is told, and a manager refunds again", async ({ page }) => {
  const id = await hold(page, 50, 1);
  await send(page, signedPaidEvent(id));
  await sql("update bookings set status = 'refund_failed' where id = $1", [id]);
  await page.goto(`/en/booking/${id}`);
  await expect(page.getByRole("heading", { name: "Your refund did not reach you" })).toBeVisible();

  await enter(page, "manager");
  await page.goto("/en/admin/bookings");
  const row = page.locator("tbody tr").first(); // ahead of later stays
  await expect(row).toHaveAttribute("data-id", id);
  await expect(row).toContainText("Refund failed");
  page.on("dialog", (d) => d.accept());
  await row.getByRole("button", { name: "Refund again" }).click();
  await expect(page.locator(`[data-id="${id}"]`)).toContainText("Refunded");
});

test("a manager presses refund after a colleague already did", async ({ page }) => {
  const id = await hold(page, 158, 1);
  await send(page, signedPaidEvent(id));
  await sql("update emails set status = 'pending' where booking_id = $1", [id]);
  await enter(page, "manager");
  await page.goto("/en/admin/bookings");
  const row = page.locator(`[data-id="${id}"]`);
  await expect(row).toContainText("Confirmed");
  expect(await (await page.request.post("/api/admin/refund", { data: { bookingId: id } })).json()).toEqual({ status: "refunded" });
  page.on("dialog", (d) => d.accept());
  await row.getByRole("button", { name: "Refund" }).click();
  await expect(row).toContainText("Refunded");
  await expect(row).toContainText("Not sent");
  await expect(row.getByRole("alert")).toHaveCount(0);

  // The unsent email ends there: no button to it, and its page says why.
  await page.goto(`/en/booking/${id}`);
  await expect(page.getByRole("link", { name: "View confirmation email" })).toHaveCount(0);
  await page.goto(`/en/booking/${id}/email`);
  await expect(page.getByText("was not sent, because this booking was refunded")).toBeVisible();
});

test("losing the connection while saving a price keeps the edit and says so", async ({ page, context }) => {
  await enter(page, "manager");
  await page.goto("/en/admin/rooms");
  const form = page.getByTestId("edit-garden");
  await form.getByLabel("English description").fill("A new description.");
  await context.setOffline(true);
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(form.getByRole("status")).toContainText("connection");
  await expect(form.getByLabel("English description")).toHaveValue("A new description.");
  await context.setOffline(false);
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(form.getByRole("status")).toHaveText("Changes saved.");
});

test("booking still works without JavaScript", async ({ browser }) => {
  const page = await (await browser.newContext({ javaScriptEnabled: false, baseURL: "http://localhost:3101" })).newPage();
  await page.goto(`/en/rooms/garden?in=${day(125)}&out=${day(126)}`);
  await page.getByLabel("Your email").fill("nojs@example.com");
  await page.getByRole("button", { name: "Hold this room" }).click();
  await page.waitForURL(/booking/);
  await expect(page.getByRole("heading", { name: "This room is held for you" })).toBeVisible();
  await page.context().close();
});

test("odd addresses give a 404 or a notice, never a server error", async ({ page }) => {
  for (const id of ["-".repeat(36), "a".repeat(36)])
    for (const path of [`booking/${id}`, `booking/${id}/email`, `checkout/${id}`])
      expect((await page.request.get(`/en/${path}`)).status(), path).toBe(404);
  expect((await page.request.get("/en/rooms/%00")).status()).toBe(404);
  for (const path of ["booking/%E0%A4%A", "booking/%ff.x", "%E0%A4%A", "rooms/%E0%A4%A", "admin/%E0%A4%A"])
    expect((await page.request.get(`/en/${path}`)).status(), path).toBe(404);
  for (const path of ["/%E0%A4%A", "/api/%E0%A4%A"]) expect((await page.request.get(path)).status(), path).toBe(400);
  expect((await page.request.get("/images/f%6Fg.jpg")).status()).toBe(200); // encoded but fine

  await page.goto(`/en/rooms?in=${day(-5)}&out=${day(-4)}`);
  await expect(page.getByTestId("replaced")).toBeVisible();
  await page.goto(`/en/rooms/garden?in=${day(-5)}&out=${day(-4)}`);
  await expect(page.getByTestId("replaced")).toBeVisible();
  await page.goto(`/en/rooms/garden?in=${day(60)}&out=${day(61)}&guests=4`);
  await expect(page.getByTestId("too-many")).toContainText("2 guests");
  await page.goto(`/en/rooms/garden?in=${day(60)}&out=${day(61)}&guests=2`);
  await expect(page.getByTestId("too-many")).toHaveCount(0);
  await expect(page.getByTestId("replaced")).toHaveCount(0);

  await enter(page, "receptionist");
  for (const week of ["9999-12-31", "0000-01-01", "0001-01-01"])
    expect((await page.request.get(`/en/admin?week=${week}`)).status(), week).toBe(200);
});

test("a manager who enters a bad price keeps the rest of the edit", async ({ page }) => {
  await enter(page, "manager");
  await page.goto("/en/admin/rooms");
  const form = page.getByTestId("edit-family");
  await form.getByLabel("English name").fill("Bigger Family Room");
  await form.getByLabel("Vietnamese name").fill("   "); // passes the browser check, refused by the server
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(form.getByRole("status")).toContainText("Not saved");
  await expect(form.getByLabel("English name")).toHaveValue("Bigger Family Room");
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
