import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Family Purse",
    short_name: "Family Purse",
    description: "Shared family expense tracking — budgets, cards, loans and reports for everyone in the family.",
    start_url: "/app/dashboard",
    scope: "/",
    display: "standalone",
    background_color: "#F3F8FC",
    theme_color: "#F3F8FC",
    icons: [
      { src: "/app-icon-192.png?v=2", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/app-icon-512.png?v=2", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/maskable-icon-512.png?v=2", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}