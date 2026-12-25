import type { Metadata, Viewport } from "next";
import { Figtree } from "next/font/google";
import { SwRegister } from "@/components/pwa/sw-register";
import { THEME_SCRIPT } from "@/lib/theme";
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
  themeColor: "#f3f8fc",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  // Draw behind the notch and the home bar so the app fills the whole screen;
  // the safe-area padding in globals.css keeps content clear of both.
  viewportFit: "cover",
  // Shrink the page when the on-screen keyboard opens, instead of sliding it
  // out from under the keyboard. Android follows this; iOS ignores it.
  interactiveWidget: "resizes-content",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-theme="ocean">
      <head>
        {/* Reads the person’s theme and sets it on <html> before anything is
            painted, so the page never flashes the wrong colours. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className={figtree.variable}>
        <div className="app-frame">{children}</div>
        <SwRegister />
      </body>
    </html>
  );
}