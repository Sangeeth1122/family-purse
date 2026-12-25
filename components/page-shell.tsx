"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  IconHome,
  IconUser,
  IconPlus,
  IconChartBar,
  IconLayoutGrid,
} from "@tabler/icons-react";
import EntryForm from "@/components/entry-form";

/** Which of the five nav items a path belongs to. Everything that is not
 *  Home, Reports or Profile is something you manage. */
function tabFor(pathname: string) {
  if (pathname.startsWith("/app/reports")) return "reports";
  if (pathname.startsWith("/app/profile") || pathname.startsWith("/app/family"))
    return "profile";
  if (
    pathname.startsWith("/app/dashboard") ||
    pathname.startsWith("/app/categories")
  )
    return "home";
  if (pathname.startsWith("/app/")) return "manage";
  return "home";
}

const NAV = [
  { key: "home", label: "Home", icon: IconHome, href: "/app/dashboard" },
  { key: "reports", label: "Reports", icon: IconChartBar, href: "/app/reports" },
  { key: "manage", label: "Manage", icon: IconLayoutGrid, href: "/app/manage" },
  { key: "profile", label: "Profile", icon: IconUser, href: "/app/profile" },
];

export default function PageShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [adding, setAdding] = useState(false);
  // The printable report is a page on its own: no nav, no add button, no frame.
  const bare = pathname.endsWith("/print");
  const active = tabFor(pathname);

  if (bare) return <>{children}</>;

  return (
    <>
      {children}

      {adding && <EntryForm onClose={() => setAdding(false)} />}

      {/* A pill that floats clear of the screen edge. Links, not buttons with
          router.push: a Link lets Next fetch the screen in the background while
          the nav is on screen, so the tap itself has almost nothing to wait for. */}
      <nav className="bottom-nav">
        <div className="nav-pill">
          {NAV.slice(0, 2).map((item) => (
            <NavLink key={item.key} item={item} active={active === item.key} />
          ))}

          <button
            type="button"
            className="nav-add"
            aria-label="Add an entry"
            onClick={() => setAdding(true)}
          >
            <IconPlus size={22} stroke={2.4} />
          </button>

          {NAV.slice(2).map((item) => (
            <NavLink key={item.key} item={item} active={active === item.key} />
          ))}
        </div>
      </nav>
    </>
  );
}

function NavLink({
  item,
  active,
}: {
  item: (typeof NAV)[number];
  active: boolean;
}) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      className={`nav-item ${active ? "active" : ""}`}
      aria-current={active ? "page" : undefined}
    >
      <Icon size={20} stroke={1.9} />
      {item.label}
    </Link>
  );
}
