"use client";
import { useEffect, useRef, useState } from "react";
import type { BoardRoom } from "@/lib/booking";
import { addDays, MAX_NIGHTS, today, validStay } from "@/lib/dates";
import type { Dict } from "@/lib/i18n";

export type Stay = { checkIn: string; checkOut: string; guests: number };

/** Dates, guests and live availability, shared by the key board and the booking form. Reads availability again when reloadOn changes. */
export function useStay(initial: Stay, initialRooms: BoardRoom[], reloadOn?: unknown) {
  const [stay, setStay] = useState(initial);
  const [rooms, setRooms] = useState(initialRooms);
  const [failed, setFailed] = useState(false);
  const first = useRef(true);
  const { checkIn, checkOut } = stay;
  const valid = validStay(checkIn, checkOut);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (!valid) return;
    const stop = new AbortController();
    fetch(`/api/availability?in=${checkIn}&out=${checkOut}`, { signal: stop.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((r) => { setRooms(r); setFailed(false); })
      .catch(() => { if (!stop.signal.aborted) setFailed(true); });
    return () => stop.abort();
  }, [checkIn, checkOut, valid, reloadOn]);

  return { stay, setStay, rooms, valid, failed };
}

export function StayFields({
  t, stay, onChange, maxGuests = 4,
}: { t: Dict["stay"]; stay: Stay; onChange: (s: Stay) => void; maxGuests?: number }) {
  return (
    <>
      <label>
        <span className="label">{t.checkIn}</span>
        <input
          className="field" type="date" name="in" required value={stay.checkIn} min={today()} max={addDays(today(), 365)}
          onChange={(e) => {
            const checkIn = e.target.value;
            const keep = !checkIn || validStay(checkIn, stay.checkOut);
            onChange({ ...stay, checkIn, checkOut: keep ? stay.checkOut : addDays(checkIn, 1) });
          }}
        />
      </label>
      <label>
        <span className="label">{t.checkOut}</span>
        <input
          className="field" type="date" name="out" required value={stay.checkOut}
          min={addDays(stay.checkIn || today(), 1)} max={addDays(stay.checkIn || today(), MAX_NIGHTS)}
          onChange={(e) => onChange({ ...stay, checkOut: e.target.value })}
        />
      </label>
      <label>
        <span className="label">{t.guests}</span>
        <select className="field" name="guests" value={stay.guests} onChange={(e) => onChange({ ...stay, guests: Number(e.target.value) })}>
          {Array.from({ length: maxGuests }, (_, i) => <option key={i + 1}>{i + 1}</option>)}
        </select>
      </label>
    </>
  );
}
