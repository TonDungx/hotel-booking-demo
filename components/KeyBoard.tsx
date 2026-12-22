"use client";
import Link from "next/link";
import type { BoardRoom } from "@/lib/booking";
import { fill, showDate } from "@/lib/format";
import type { Dict } from "@/lib/i18n";
import { StayFields, useStay, type Stay } from "./stay";

/** The reception key board: floors stacked as in the building, one hook per room. */
export function KeyBoard({
  locale, t, tStay, types, initial, initialRooms,
}: {
  locale: string; t: Dict["board"]; tStay: Dict["stay"]; types: { slug: string; name: string }[];
  initial: Stay; initialRooms: BoardRoom[];
}) {
  const { stay, setStay, rooms, valid, failed } = useStay(initial, initialRooms);
  const query = `?in=${stay.checkIn}&out=${stay.checkOut}&guests=${stay.guests}`;
  const free = rooms.filter((r) => r.free).length;

  return (
    <div className="rounded-lg bg-pine p-4 text-white sm:p-6">
      <form action={`/${locale}/rooms`} className="grid grid-cols-2 gap-3 sm:grid-cols-[1fr_1fr_5.5rem]">
        <StayFields t={tStay} stay={stay} onChange={setStay} />
        <button className="btn self-end bg-brass text-pine hover:bg-[#f0c778] sm:col-span-3" disabled={!valid}>{tStay.search}</button>
      </form>

      <h2 className="mt-6 text-xl">{t.title}</h2>
      <p aria-live="polite" className="text-sm text-[#c9d9d3]" data-testid="board-summary">
        {!valid ? tStay.invalid : failed ? tStay.offline : fill(t.summary, {
          free, total: rooms.length, in: showDate(stay.checkIn, locale), out: showDate(stay.checkOut, locale),
        })}
      </p>

      <div className="mt-4 space-y-3">
        {types.map((type) => {
          const own = rooms.filter((r) => r.slug === type.slug);
          const left = own.filter((r) => r.free).length;
          return (
            <section key={type.slug} aria-label={type.name}>
              <p className="mb-1.5 flex justify-between text-sm">
                <span className="font-semibold">{type.name}</span>
                <span className="text-[#c9d9d3]">{left ? fill(t.left, { n: left }) : t.none}</span>
              </p>
              <ul className="keys">
                {own.map((r) => (
                  <li key={r.number}>
                    {r.free && valid ? (
                      <Link prefetch={false} className="key" href={`/${locale}/rooms/${r.slug}${query}`} aria-label={fill(t.free, { number: r.number })}>
                        <span className="fob">{r.number}</span>
                      </Link>
                    ) : (
                      <span className="key taken" role="img" aria-label={fill(t.taken, { number: r.number })}>
                        <span className="painted">{r.number}</span>
                        <span className="fob" />
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
