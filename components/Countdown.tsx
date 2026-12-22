"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

/** Re-reads the booking, because only the webhook can confirm it. Rests while the tab is hidden. */
export function Poll({ every }: { every: number }) {
  const router = useRouter();
  useEffect(() => {
    const poll = setInterval(() => { if (!document.hidden) router.refresh(); }, every);
    return () => clearInterval(poll);
  }, [every, router]);
  return null;
}

/** Counts down to the end of the hold. */
export function Countdown({ until, label }: { until: string; label: string }) {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setLeft(Math.max(0, Math.floor((Date.parse(until) - Date.now()) / 1000)));
    tick();
    const clock = setInterval(tick, 1000);
    return () => clearInterval(clock);
  }, [until]);
  return (
    <p role="timer" className="mt-6">
      <Poll every={5000} />
      <span className="block text-moss">{label}</span>
      <span className="font-display text-6xl font-semibold tabular-nums" data-testid="countdown">
        {left === null ? "\u2007" : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`}
      </span>
    </p>
  );
}
