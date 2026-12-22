import { createHmac, timingSafeEqual } from "node:crypto";
import { requireSimulation } from "./config";

// Simulated staff sign-in: a signed cookie holding one of the two seeded staff ids.
export const SESSION_COOKIE = "demo_staff";
export const SESSION_HOURS = 8;
export const demoStaff = {
  reception: "00000000-0000-4000-8000-000000000001",
  manager: "00000000-0000-4000-8000-000000000002",
};

function sign(body: string) {
  requireSimulation("staff sign-in", "NEXT_PUBLIC_SUPABASE_URL");
  if (!process.env.SESSION_SECRET) throw new Error("SESSION_SECRET is not set.");
  return createHmac("sha256", process.env.SESSION_SECRET).update(body).digest("hex");
}

export function createSession(userId: string) {
  const body = `${userId}.${Date.now() + SESSION_HOURS * 3_600_000}`;
  return `${body}.${sign(body)}`;
}

export function readSession(token: string | undefined): string | null {
  if (!token) return null;
  const [userId, expires, mac] = token.split(".");
  const expected = Buffer.from(sign(`${userId}.${expires}`));
  const given = Buffer.from(mac ?? "");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  return Number(expires) > Date.now() ? userId : null;
}
