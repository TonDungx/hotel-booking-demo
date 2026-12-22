import type { NextRequest } from "next/server";
import { roomBoard } from "@/lib/booking";
import { validStay } from "@/lib/dates";

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const checkIn = q.get("in");
  const checkOut = q.get("out");
  if (!validStay(checkIn, checkOut)) return Response.json({ error: "invalid dates" }, { status: 400 });
  return Response.json(await roomBoard(checkIn!, checkOut!));
}
