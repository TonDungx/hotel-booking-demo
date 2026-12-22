import { getStaff } from "@/lib/auth";
import { getBooking, isUuid } from "@/lib/booking";
import { sendConfirmation } from "@/lib/email";

/** Any staff member can send a confirmation again when it was refused or never finished. */
export async function POST(req: Request) {
  if (!(await getStaff())) return Response.json({ error: "sign in first" }, { status: 401 });
  const bookingId = (await req.json().catch(() => null))?.bookingId;
  if (!isUuid(bookingId)) return Response.json({ error: "bookingId is required" }, { status: 400 });

  const b = await getBooking(bookingId);
  if (b?.status !== "confirmed") return Response.json({ status: "not_confirmed" }, { status: 409 });
  await sendConfirmation(b, true);
  const status = (await getBooking(bookingId))?.email_status;
  return Response.json({ status }, { status: status === "sent" || status === "simulated" ? 200 : 409 });
}
