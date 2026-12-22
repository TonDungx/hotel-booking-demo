# Dốc Sương: hotel booking demo

![Home page with the key board](docs/screenshots/home-1440.png)

A bilingual (Vietnamese and English) hotel site with real availability, Stripe Checkout and an admin panel, where two guests can never book the same room.

**This is a personal project.** The hotel, its guests and its bookings are fictional. It is not client work.

Live demo: not deployed yet. Run it locally with the steps below.

| Choosing dates | Room calendar |
|---|---|
| ![Booking form](docs/screenshots/room-1440.png) | ![Weekly calendar in the admin panel](docs/screenshots/admin-calendar-1440.png) |

## The problem

A small hotel wants direct bookings without a receptionist checking a spreadsheet. The hard part is not the form. It is what happens when two people take the last room in the same second, when a guest pays and closes the tab, or when Stripe sends the same notice three times.

## How it works

```
guest picks dates -> create_hold()            PostgreSQL holds one room for 35 minutes
                  -> Stripe Checkout          expires after 30 minutes
                  -> guest pays
Stripe webhook    -> signature check
                  -> confirm_booking()        hold becomes confirmed, once per event
                  -> confirmation email       once per booking
                  -> or a refund              if the room was already released
```

## Decisions

- **The database prevents double booking.** An `EXCLUDE` constraint on room and date range rejects overlaps, whatever the application code does. Checking out and checking in on the same day is allowed.
- **Holds take turns.** Concurrent inserts against an exclusion constraint can deadlock. With 20 simultaneous guests, some rounds took 17 to 19 seconds and most guests got a deadlock error. An advisory lock inside `create_hold()` removes that; the test runs ten rounds.
- **Only the webhook confirms.** The thank-you page reads the status. Opening its address does nothing.
- **A repeated webhook finishes the job.** If the server stopped between confirming and emailing, or a refund call failed, Stripe gets no success answer and delivers the event again. That delivery does the missing step.
- **One email per booking.** A delivery claims the email and saves the claim before it calls Resend, so no database connection or lock is held while Resend answers. Other copies of the event get a 503 until the email is done, which makes Stripe deliver again later. The call may take 15 seconds; a claim older than 2 minutes is taken over by the next delivery.
- **No answer is not a refusal.** After a timeout or a Resend outage the email stays "Sending" and is repeated with the same content and idempotency key, which Resend honours for 24 hours. A repeat later than that could send a second email. An email Resend refuses is marked "Failed". Staff can send either kind again from the bookings list. If the booking is refunded first, the email is cancelled.
- **Stripe decides what is refunded.** Stripe repeats its first answer to an idempotency key, a 500 included, and forgets the key after a day or more. So the server reads the payment's refunds from Stripe before each attempt, and again after an unclear answer. If the money is already back, the booking just catches up. If Stripe only repeats an old answer that led to no refund, the server asks again with a new key; Stripe never refunds more than is left of a payment.
- **A refund can still fail later.** A bank may send back a refund that Stripe already accepted. Stripe then sends `refund.failed` or `refund.updated`. The server takes that only as a signal and reads the refunds from Stripe, so repeated or late events do no harm. The booking becomes "Refund failed", the room stays free for others, and a manager can refund again.
- **The same form gives the same hold.** The form makes a random key, and a unique index stores a hash of the key and the details entered. If the connection drops after the room was held, pressing the button again opens that booking instead of holding a second room.
- **A few unpaid holds per address.** One internet address can have 5 rooms waiting for payment at a time. Paying, or running out of time, frees a place. Only a keyed hash of the address is stored.
- **Prices come from the database.** The form never sends an amount that the server uses. VND has no decimals, so amounts are not multiplied by 100.
- **Roles are enforced twice.** Admin pages and APIs check the role, and staff queries run as the Supabase `authenticated` role, so row level security applies to them as well. No role can write to bookings directly.
- **Expired holds need no cron.** They are released when the next guest asks for a room.

## Stack

Next.js 16 (App Router, `proxy.ts`), TypeScript, Tailwind CSS 4, PostgreSQL 16 or Supabase, Stripe Checkout, Resend, Sentry, Vitest, Playwright.

## Run it

Needs Node.js 22 or newer and Docker.

```bash
docker compose up -d
npm install
cp .env.example .env
npm run db:migrate     # tables, 4 room types, 20 rooms, sample stays
npm run dev            # http://localhost:3101
```

Admin panel: http://localhost:3101/en/admin, then "Enter as receptionist" or "Enter as manager".

### Simulated services

With no keys in `.env`, each outside service has a simulated version, and the site labels it "Simulated".

| Service | With keys | Without keys |
|---|---|---|
| Stripe | Checkout and refunds | A local checkout page that sends a signed event through the real webhook code |
| Resend | Sends the email | The email is stored and shown on the booking page |
| Supabase Auth | Email and password | Two one-click staff accounts |
| Sentry | Reports errors | Errors go to the server log |

Simulated versions of Stripe, Resend and Supabase Auth refuse to run in a production build unless `ALLOW_SIMULATED=1` is set.

### Using Supabase and Stripe

1. Run the files in `supabase/migrations` in order, then `select reset_demo();`.
2. Create the staff users in Supabase Auth and add their ids to the `staff` table with the role `reception` or `manager`.
3. Point `DATABASE_URL` at the Supabase connection string and fill in the other keys.
4. Send the events `checkout.session.completed`, `refund.created`, `refund.updated` and `refund.failed` to `/api/stripe/webhook`.
5. `vercel.json` calls `/api/cron/reset` once a day to restore the sample data. Set `CRON_SECRET`.

## Tests

```bash
docker compose exec db createdb -U postgres hotel_test   # once
npm test                                                  # rules, webhook, refunds, row level security
npm run build && npx playwright install chromium && npm run test:e2e
```

`PW_CHANNEL=chrome npm run test:e2e` uses an installed Chrome instead of the Playwright download.

Results on 23 December 2026, on a Windows 11 laptop with 16 GB of RAM:

| Check | Result |
|---|---|
| Vitest | 48 of 48 passed |
| Playwright, production build, Chrome | 23 of 23 passed |
| 20 guests race for the last room, 10 rounds | 1 booking and 19 "sold out" every round |
| Same webhook event three times | 1 booking, 1 email |
| Lighthouse mobile performance, 3 runs per page | Home 100, 100, 98. Rooms 100, 100, 99. Room detail 100, 100, 99 |

The browser test pays through the simulated checkout. Paying with a Stripe test card has not been run, because it needs a Stripe account.

To repeat the Lighthouse runs, start the production build with `ALLOW_SIMULATED=1` and run:

```bash
npx lighthouse@13.9.1 http://localhost:3101/vi --chrome-flags="--headless=new" --view
```

## Limits

- Not yet run against live Stripe, Resend, Supabase or Sentry accounts.
- The hold limit reads `x-forwarded-for`, which Vercel overwrites so that visitors cannot fake it. Behind another proxy, make sure it does the same. Someone with many addresses can still get around the limit; a CAPTCHA would be the next step.
- Guests who share one address, such as an office, share its 5 unpaid holds.
- Protection against holding two rooms by pressing twice needs JavaScript, and HTTPS or localhost. Without them the form still works, but sending it again holds another room.
- Refunds made in the Stripe dashboard are not picked up until a manager presses "Refund" on the booking.
- If Stripe refuses a refund, staff have to pay the guest back another way. The booking cannot be marked as settled by hand.
- If a guest pays twice for one booking, the extra payment is refunded automatically. If the bank rejects that refund, only the Stripe dashboard shows it.
- A confirmation email sent again after more than 24 hours without a clear answer from Resend could arrive twice.
- The bookings list shows the latest 100.

## Photos

From Wikimedia Commons, resized. They show other places, not this fictional hotel.

| File | Author | License |
|---|---|---|
| `fog.jpg` | [Vadim Sherbakov](https://commons.wikimedia.org/wiki/File:Foggy_pine_(Unsplash).jpg) | CC0 |
| `garden.jpg` | [Markus Spiske](https://commons.wikimedia.org/wiki/File:Hotel_bedroom_windows_(Unsplash).jpg) | CC0 |
| `breakfast.jpg` | [Toa Heftiba](https://commons.wikimedia.org/wiki/File:Barcelona,_Spain_(Unsplash_cVAEJL4rq8Y).jpg) | CC0 |
| `pine-veranda.jpg` | [IFERREIRO](https://commons.wikimedia.org/wiki/File:Bedroom_king_size.jpg) | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0) |
| `family.jpg` | [IFERREIRO](https://commons.wikimedia.org/wiki/File:Bedroom_twin_beds.jpg) | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0) |
| `attic.jpg` | [Simon Lee](https://commons.wikimedia.org/wiki/File:Mansarda_(Simon_Lee).jpg) | [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0) |
| `grounds.jpg` | [Андрей Бобровский](https://commons.wikimedia.org/wiki/File:Vietnam_-_panoramio_(88).jpg) | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0) |
| `pines.jpg` | [Yuri Samoylov](https://commons.wikimedia.org/wiki/File:2025-03-20_Pine_forest_on_Mtatsminda_Range_in_fog.jpg) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
