"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { BookingError, createBooking } from "@/lib/booking";
import { isLocale } from "@/lib/i18n";

export type BookState = { error?: "SOLD_OUT" | "INVALID" | "TOO_MANY" | "ERROR" | "UNSURE" };

export async function book(_: BookState, form: FormData): Promise<BookState> {
  const text = (k: string) => String(form.get(k) ?? "");
  const locale = isLocale(text("locale")) ? (text("locale") as "vi" | "en") : "vi";
  let id: string;
  try {
    id = await createBooking({
      slug: text("slug"), checkIn: text("in"), checkOut: text("out"),
      guests: Number(text("guests")), email: text("email"), locale,
      formKey: text("key"), address: (await headers()).get("x-forwarded-for")?.split(",")[0].trim(),
    });
  } catch (e) {
    if (e instanceof BookingError) return { error: e.code };
    console.error("booking failed", e);
    return { error: "ERROR" };
  }
  redirect(`/${locale}/booking/${id}`);
}
