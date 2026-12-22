"use server";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getStaff } from "@/lib/auth";
import { usesSupabaseAuth } from "@/lib/config";
import { asUser } from "@/lib/db";
import { isLocale } from "@/lib/i18n";
import { createSession, demoStaff, SESSION_COOKIE, SESSION_HOURS } from "@/lib/session";
import { supabaseServer } from "@/lib/supabase/server";

const home = (form: FormData) => `/${isLocale(form.get("locale")) ? form.get("locale") : "vi"}/admin`;

export async function signIn(form: FormData) {
  const as = form.get("as");
  if (usesSupabaseAuth()) {
    const demo = as === "reception";
    const { error } = await (await supabaseServer()).auth.signInWithPassword({
      email: demo ? process.env.DEMO_RECEPTION_EMAIL! : String(form.get("email")),
      password: demo ? process.env.DEMO_RECEPTION_PASSWORD! : String(form.get("password")),
    });
    if (error) redirect(`${home(form)}/login?failed=1`);
  } else {
    if (as !== "reception" && as !== "manager") redirect(`${home(form)}/login?failed=1`);
    (await cookies()).set(SESSION_COOKIE, createSession(demoStaff[as]), {
      httpOnly: true, sameSite: "lax", path: "/", maxAge: SESSION_HOURS * 3600,
      secure: process.env.APP_URL?.startsWith("https:") ?? false,
    });
  }
  redirect(home(form));
}

export async function signOut(form: FormData) {
  if (usesSupabaseAuth()) await (await supabaseServer()).auth.signOut();
  (await cookies()).delete(SESSION_COOKIE);
  redirect(`${home(form)}/login`);
}

export type SaveState = { saved?: boolean; failed?: boolean; offline?: boolean };

export async function saveRoomType(_: SaveState, form: FormData): Promise<SaveState> {
  const staff = await getStaff();
  if (staff?.role !== "manager") return { failed: true };
  const text = (k: string) => String(form.get(k) ?? "").trim();
  const price = Number(text("price"));
  const values = [text("name_vi"), text("name_en"), text("description_vi"), text("description_en")];
  if (!Number.isInteger(price) || price < 10_000 || price > 100_000_000 || values.some((v) => !v || v.length > 1000))
    return { failed: true };
  // Runs as the manager, so the database policy has to agree as well.
  const { rowCount } = await asUser(staff.userId, (db) =>
    db.query(
      "update room_types set name_vi = $1, name_en = $2, description_vi = $3, description_en = $4, price_vnd = $5 where slug = $6",
      [...values, price, text("slug")],
    ),
  );
  revalidatePath("/", "layout");
  return rowCount ? { saved: true } : { failed: true };
}
