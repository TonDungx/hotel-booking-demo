import { hasCronSecret } from "@/lib/cron";
import { pool } from "@/lib/db";

export async function GET(req: Request) {
  if (!hasCronSecret(req)) return new Response("Unauthorized", { status: 401 });
  await pool.query("select reset_demo()");
  return Response.json({ reset: true });
}
