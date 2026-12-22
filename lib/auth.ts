import { cookies } from "next/headers";
import { cache } from "react";
import { usesSupabaseAuth } from "./config";
import { asUser } from "./db";
import { readSession, SESSION_COOKIE } from "./session";
import { supabaseServer } from "./supabase/server";

export type Staff = { userId: string; role: "reception" | "manager" };

/** Who is signed in, or null. The role always comes from the staff table, never from the cookie. */
export const getStaff = cache(async (): Promise<Staff | null> => {
  const userId = usesSupabaseAuth()
    ? (await (await supabaseServer()).auth.getUser()).data.user?.id
    : readSession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!userId) return null;
  const { rows } = await asUser(userId, (db) => db.query("select role from staff where user_id = $1", [userId]));
  return rows[0] ? { userId, role: rows[0].role } : null;
});
