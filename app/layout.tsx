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
      // app/favicon.ico is added by Next itself. Raise ?v= when the artwork
      // changes: browsers and phones hold on to an icon by its address.
      { url: "/favicon-16.png?v=2", sizes: "16x16", type: "image/png" },
      { url: "/favicon-32.png?v=2", sizes: "32x32", type: "image/png" },
      { url: "/app-icon-192.png?v=2", sizes: "192x192", type: "image/png" },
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
        {/* The iPhone home-screen icon. Written here and not in metadata so it
            is always in the head of every page, whatever Next does with
            metadata on pages that wait for data. */}
        <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png?v=2" />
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