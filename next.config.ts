import type { NextConfig } from "next";

// `output: "standalone"` is for self-hosting (Docker, a plain Node server).
// On Vercel it breaks the build — Vercel's own packaging step then looks for
// .next/next-server.js.nft.json, which a standalone build does not write —
// so it is switched off when Vercel is the one building.
const nextConfig: NextConfig = {
  ...(process.env.VERCEL ? {} : { output: "standalone" as const }),
};

export default nextConfig;
