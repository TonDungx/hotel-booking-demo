import type { Instrumentation } from "next";

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

export async function register() {
  if (dsn && process.env.NEXT_RUNTIME === "nodejs") (await import("@sentry/nextjs")).init({ dsn });
}

export const onRequestError: Instrumentation.onRequestError = async (...args) => {
  if (dsn && process.env.NEXT_RUNTIME === "nodejs") {
    const Sentry = await import("@sentry/nextjs");
    Sentry.captureRequestError(...args);
    await Sentry.flush(2000);
  } else console.error("[error tracking simulated: no Sentry DSN]", args[1].method, args[1].path);
};
