import { hasCronSecret } from "@/lib/cron";

// Throws on purpose, to check that errors reach Sentry.
export async function GET(req: Request) {
  if (!hasCronSecret(req)) return new Response("Unauthorized", { status: 401 });
  throw new Error("Sentry test error");
}
