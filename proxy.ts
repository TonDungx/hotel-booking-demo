import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { usesSupabaseAuth } from "./lib/config";
import { locales } from "./lib/i18n";
import { readSession, SESSION_COOKIE } from "./lib/session";

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const locale = locales.find((l) => pathname === `/${l}` || pathname.startsWith(`/${l}/`));

  if (!locale) {
    const wanted = /^\s*en\b/i.test(req.headers.get("accept-language") ?? "") ? "en" : "vi";
    const url = req.nextUrl.clone();
    url.pathname = `/${wanted}${pathname === "/" ? "" : pathname}`;
    return NextResponse.redirect(url);
  }

  const admin = `/${locale}/admin`;
  if (pathname !== admin && !pathname.startsWith(`${admin}/`)) return;

  // First gate only. Every admin page and API checks the role again with getStaff().
  let res = NextResponse.next({ request: req });
  let signedIn: boolean;
  if (usesSupabaseAuth()) {
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
      {
        cookies: {
          getAll: () => req.cookies.getAll(),
          setAll: (list) => {
            for (const c of list) req.cookies.set(c.name, c.value);
            res = NextResponse.next({ request: req });
            for (const c of list) res.cookies.set(c.name, c.value, c.options);
          },
        },
      },
    );
    signedIn = !!(await supabase.auth.getUser()).data.user;
  } else signedIn = !!readSession(req.cookies.get(SESSION_COOKIE)?.value);

  if (!signedIn && pathname !== `${admin}/login`)
    return NextResponse.redirect(new URL(`${admin}/login`, req.url));
  return res;
}

export const config = { matcher: ["/((?!api|_next|.*\\..*).*)"] };
