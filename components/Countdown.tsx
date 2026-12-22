"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

/** Counts down to the end of the hold and re-reads the booking, because only the webhook can confirm it. */
export function Countdown({ until, label }: { until: string; label: string }) {
  const router = useRouter();
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setLeft(Math.max(0, Math.floor((Date.parse(until) - Date.now()) / 1000)));
    tick();
    const clock = setInterval(tick, 1000);
    const poll = setInterval(() => router.refresh(), 5000);
    return () => { clearInterval(clock); clearInterval(poll); };
  }, [until, router]);
  return (
    <p role="timer" className="mt-6">
      <span className="block text-moss">{label}</span>
      <span className="font-display text-6xl font-semibold tabular-nums" data-testid="countdown">
        {left === null ? "\u2007" : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`}
      </span>
    </p>
  );
}
