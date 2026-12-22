import { redirect } from "next/navigation";
import { getStaff } from "./auth";

/** A layout is not re-run on every navigation, so each admin page checks for itself. */
export async function requireStaff(locale: string) {
  return (await getStaff()) ?? redirect(`/${locale}/admin/login`);
}
