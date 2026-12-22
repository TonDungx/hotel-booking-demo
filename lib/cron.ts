import { timingSafeEqual } from "node:crypto";

/** Vercel Cron sends "Authorization: Bearer <CRON_SECRET>". With no secret set, nobody gets in. */
export function hasCronSecret(req: Request) {
  if (!process.env.CRON_SECRET) return false;
  const want = Buffer.from(`Bearer ${process.env.CRON_SECRET}`);
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  return got.length === want.length && timingSafeEqual(got, want);
}
