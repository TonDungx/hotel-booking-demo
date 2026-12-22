"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function RefundButton({ id, text }: { id: string; text: { label: string; confirm: string; failed: string; busy: string } }) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
  async function refund() {
    if (!confirm(text.confirm)) return;
    setState("busy");
    const ok = await fetch("/api/admin/refund", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ bookingId: id }),
    }).then((r) => r.ok, () => false);
    setState(ok ? "idle" : "failed");
    if (ok) router.refresh();
  }
  return (
    <>
      <button className="link min-h-11 cursor-pointer" disabled={state === "busy"} onClick={refund}>{state === "busy" ? text.busy : text.label}</button>
      {state === "failed" && <span role="alert" className="block text-sm">{text.failed}</span>}
    </>
  );
}
