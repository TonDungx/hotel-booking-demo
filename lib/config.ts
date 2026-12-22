export const appUrl = process.env.APP_URL ?? "http://localhost:3101";

/** Simulated services never switch themselves on in production: it takes ALLOW_SIMULATED=1. */
export function requireSimulation(service: string, missingKey: string) {
  if (process.env.NODE_ENV === "production" && process.env.ALLOW_SIMULATED !== "1")
    throw new Error(`${missingKey} is not set, and simulated ${service} is disabled in production.`);
}

export const usesStripe = () => !!process.env.STRIPE_SECRET_KEY;
export const usesSupabaseAuth = () =>
  !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
