import { getStaff } from "@/lib/auth";
import { refundBooking } from "@/lib/booking";

export async function POST(req: Request) {
  const staff = await getStaff();
  if (!staff) return Response.json({ error: "sign in first" }, { status: 401 });
  if (staff.role !== "manager") return Response.json({ error: "managers only" }, { status: 403 });

  const { bookingId } = await req.json().catch(() => ({}));
  if (typeof bookingId !== "string" || !/^[0-9a-f-]{36}$/i.test(bookingId))
    return Response.json({ error: "bookingId is required" }, { status: 400 });
  if (!(await refundBooking(bookingId)))
    return Response.json({ error: "only a confirmed booking can be refunded" }, { status: 409 });
  return Response.json({ status: "refunded" });
}
