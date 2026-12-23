import type { Metadata, Viewport } from "next";
import { Figtree } from "next/font/google";
import { SwRegister } from "@/components/pwa/sw-register";
import { VisualViewport } from "@/components/visual-viewport";
import "./globals.css";

const figtree = Figtree({
  subsets: ["latin"],
  variable: "--font-figtree",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Family Purse",
  description:
    "Shared family expense tracking — budgets, cards, loans and reports for everyone in the family.",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Family Purse",
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/favicon-16.png", sizes: "16x16", type: "image/png" },
      { url: "/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/icon.svg", sizes: "any", type: "image/svg+xml" },
    ],
    apple: "/apple-touch-icon.png",
    other: [
      { rel: "icon", type: "image/png", sizes: "192x192", url: "/app-icon-192.png" },
      { rel: "icon", type: "image/png", sizes: "512x512", url: "/app-icon-512.png" },
    ],
  },
};

export const viewport: Viewport = {
  themeColor: "#F7F4EE",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  // Draw behind the notch and the home bar so the app fills the whole screen;
  // the safe-area padding in globals.css keeps content clear of both.
  viewportFit: "cover",
  // Shrink the page when the on-screen keyboard opens, instead of sliding it
  // out from under the keyboard. This is what keeps a sheet's save button
  // reachable while typing.
  interactiveWidget: "resizes-content",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className={figtree.variable} style={{ background: "#F7F4EE" }}>
        <div className="app-frame">{children}</div>
        <VisualViewport />
        <SwRegister />
      </body>
    </html>
  );
}