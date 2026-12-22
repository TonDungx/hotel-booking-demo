import type { NextConfig } from "next";

export default {
  poweredByHeader: false,
  images: { formats: ["image/avif", "image/webp"], qualities: [60, 75] },
} satisfies NextConfig;
