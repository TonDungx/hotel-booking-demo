import { notFound } from "next/navigation";

// Sends unknown addresses to the translated not-found page.
export default function Missing() {
  notFound();
}
