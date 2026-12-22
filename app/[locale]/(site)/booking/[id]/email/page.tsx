import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Poll } from "@/components/Countdown";
import { getBooking } from "@/lib/booking";
import { pool } from "@/lib/db";
import { fill } from "@/lib/format";
import { getDict } from "@/lib/i18n";

export async function generateMetadata({ params }: PageProps<"/[locale]/booking/[id]/email">): Promise<Metadata> {
  return { title: getDict((await params).locale).emailPage.title, robots: { index: false } };
}

export default async function EmailPage({ params }: PageProps<"/[locale]/booking/[id]/email">) {
  const { locale, id } = await params;
  if (!(await getBooking(id))) notFound();
  const t = getDict(locale);
  const mail = (await pool.query("select subject, html, status, recipient from emails where booking_id = $1", [id])).rows[0];
  const note = { sent: t.simulated.emailSent, failed: t.simulated.emailFailed, pending: t.simulated.emailPending };

  return (
    <div className="wrap max-w-3xl pt-12">
      <h1 className="title">{t.emailPage.title}</h1>
      {mail?.status === "pending" && <Poll every={5000} />}
      {mail?.status === "cancelled" ? <p className="mt-6">{t.emailPage.cancelled}</p> : mail ? (
        <>
          <p className="notice mt-6">
            {mail.status === "simulated"
              ? <><strong>{t.simulated.label}.</strong> {t.simulated.email}</>
              : fill(note[mail.status as keyof typeof note], { to: mail.recipient })}
          </p>
          <p className="mt-6 font-semibold">{mail.subject}</p>
          <iframe title={mail.subject} srcDoc={mail.html} sandbox="allow-popups allow-top-navigation-by-user-activation" className="mt-3 h-[720px] w-full rounded-sm border border-line" />
        </>
      ) : <p className="mt-6">{t.emailPage.none}</p>}
      <Link href={`/${locale}/booking/${id}`} className="link mt-6 inline-block py-2">{t.simulated.back}</Link>
    </div>
  );
}
