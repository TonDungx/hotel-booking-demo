"use client";
import { useState } from "react";
import { validStay } from "@/lib/dates";
import type { Dict } from "@/lib/i18n";
import { StayFields, type Stay } from "./stay";

export function SearchForm({ t, initial }: { t: Dict["stay"]; initial: Stay }) {
  const [stay, setStay] = useState(initial);
  return (
    <form className="grid grid-cols-2 gap-3 md:grid-cols-[12rem_12rem_7rem_auto] md:justify-start">
      <StayFields t={t} stay={stay} onChange={setStay} />
      <button className="btn self-end" disabled={!validStay(stay.checkIn, stay.checkOut)}>{t.search}</button>
    </form>
  );
}
