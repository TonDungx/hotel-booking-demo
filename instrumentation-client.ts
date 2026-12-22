// The Sentry SDK is only downloaded by the browser when a DSN is configured.
if (process.env.NEXT_PUBLIC_SENTRY_DSN)
  import("@sentry/nextjs").then((s) => s.init({ dsn: process.env.NEXT_PUBLIC_SENTRY_DSN }));
