"use client";
import { useParams } from "next/navigation";
import { useEffect } from "react";

// Written out here, so the error page does not download both dictionaries.
const text = {
  vi: ["Trang gặp lỗi", "Dữ liệu của bạn vẫn an toàn. Hãy thử tải lại.", "Tải lại"],
  en: ["This page ran into a problem", "Your data is safe. Try loading it again.", "Load again"],
};

export default function ErrorPage({ error }: { error: Error }) {
  const [title, body, retry] = text[useParams().locale === "en" ? "en" : "vi"];
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_SENTRY_DSN) import("@sentry/nextjs").then((s) => s.captureException(error));
  }, [error]);
  return (
    <div className="wrap pt-16">
      <h1 className="title">{title}</h1>
      <p className="mt-4 text-lg">{body}</p>
      <button className="btn mt-6" onClick={() => location.reload()}>{retry}</button>
    </div>
  );
}
