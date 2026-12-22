"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

/** A staff action on one booking. The API answers with a status, and messages says what each one means. */
export function ActionButton({ url, id, label, busy, confirm, messages }: {
  url: string; id: string; label: string; busy: string; confirm?: string; messages: Record<string, string> & { failed: string };
}) {
  const router = useRouter();
  const [state, setState] = useState<{ busy?: boolean; message?: string }>({});
  async function run() {
    if (confirm && !window.confirm(confirm)) return;
    setState({ busy: true });
    const { ok, status } = await fetch(url, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ bookingId: id }),
    }).then(async (r) => ({ ok: r.ok, status: (await r.json()).status as string }))
      .catch(() => ({ ok: false, status: "failed" }));
    setState({ message: messages[status] ?? (ok ? undefined : messages.failed) });
    router.refresh(); // whatever the answer, the row may have changed
  }
  return (
    <>
      <button className="link block min-h-11 cursor-pointer" disabled={state.busy} onClick={run}>{state.busy ? busy : label}</button>
      {state.message && <span role="alert" className="block text-sm md:max-w-44">{state.message}</span>}
    </>
  );
}
