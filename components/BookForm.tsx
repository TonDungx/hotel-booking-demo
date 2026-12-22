"use client";
import { useState, type FormEvent } from "react";
import { book } from "@/app/[locale]/(site)/rooms/[slug]/actions";
import type { BoardRoom } from "@/lib/booking";
import { nightsBetween } from "@/lib/dates";
import { fill, money } from "@/lib/format";
import type { Dict } from "@/lib/i18n";
import { useKeptForm } from "./keep-form";
import { StayFields, useStay, type Stay } from "./stay";

export function BookForm({
  locale, slug, price, maxGuests, t, tStay, tRooms, initial, initialRooms, simulated,
}: {
  locale: string; slug: string; price: number; maxGuests: number; t: Dict["book"]; tStay: Dict["stay"]; tRooms: Dict["rooms"];
  initial: Stay; initialRooms: BoardRoom[]; simulated?: string;
}) {
  const { state, action, submit, pending } = useKeptForm(book, { error: "UNSURE" });
  const { stay, setStay, rooms, valid, failed } = useStay(initial, initialRooms, state.error === "SOLD_OUT" ? state : undefined);
  const [sent, setSent] = useState<Stay>();
  const free = rooms.filter((r) => r.slug === slug && r.free).length;
  const nights = valid ? nightsBetween(stay.checkIn, stay.checkOut) : 0;

  function send(e: FormEvent<HTMLFormElement>) {
    // Kept for as long as this form is open, so pressing again after a lost answer finds the same hold.
    const key = e.currentTarget.elements.namedItem("key") as HTMLInputElement;
    key.value ||= crypto.randomUUID?.() ?? ""; // missing on plain http, where a repeat is then a new hold
    setSent(stay);
    submit(e);
  }

  return (
    <form action={action} onSubmit={send} className="rounded-lg bg-white p-5 sm:p-7">
      <h2 className="text-2xl">{t.heading}</h2>
      <div className="mt-5 grid grid-cols-2 gap-3">
        <StayFields t={tStay} stay={stay} onChange={setStay} maxGuests={maxGuests} />
        <p aria-live="polite" className="self-end pb-3 text-sm font-semibold" data-testid="free">
          {!valid ? tStay.invalid : failed ? tStay.offline : free ? fill(tRooms.available, { n: free }) : tRooms.soldOut}
        </p>
        <label className="col-span-2">
          <span className="label">{t.email}</span>
          <input className="field" type="email" name="email" required maxLength={254} autoComplete="email" aria-describedby="email-hint" />
        </label>
      </div>
      <p id="email-hint" className="mt-1 text-sm text-moss">{t.emailHint}</p>
      <input type="hidden" name="key" />
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="locale" value={locale} />

      <p className="mt-5 flex justify-between border-t border-line pt-4 text-lg">
        <span>{fill(t.total, { n: nights })}</span>
        <strong data-testid="total">{money(price * nights, locale)}</strong>
      </p>
      <button className="btn mt-4 w-full" disabled={pending || !valid || !free}>{pending ? t.submitting : t.submit}</button>
      {/* An answer about other dates is no longer true, so it goes away when they change. */}
      {state.error && !pending && (!sent || sent === stay) && <p role="alert" className="notice mt-4">{t[state.error]}</p>}
      <p className="mt-3 text-sm text-moss">{t.note}{simulated && ` ${simulated}`}</p>
    </form>
  );
}
