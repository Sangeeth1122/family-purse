"use client";

import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  IconHome,
  IconFolder,
  IconUser,
  IconPlus,
  IconCreditCard,
  IconScale,
  IconFolderOpen,
  IconWallet,
  IconBuildingBank,
  IconReceipt,
  IconList,
  IconChartBar,
  IconPig,
} from "@tabler/icons-react";
import AddTransactionSheet from "@/components/add-transaction-sheet";

const MANAGE = [
  { href: "/app/entries", label: "Entries", icon: IconList },
  { href: "/app/budgets", label: "Budgets", icon: IconWallet },
  { href: "/app/bills", label: "Bills", icon: IconReceipt },
  { href: "/app/accounts", label: "Accounts", icon: IconBuildingBank },
  { href: "/app/cards", label: "Cards", icon: IconCreditCard },
  { href: "/app/loans", label: "Loans", icon: IconScale },
  { href: "/app/projects", label: "Projects", icon: IconFolderOpen },
  { href: "/app/investments", label: "Investments", icon: IconPig },
];

export default function PageShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [adding, setAdding] = useState(false);
  // The printable report is a page on its own: no nav, no add button, no frame.
  const bare = pathname.endsWith("/print");
  const [manageOpen, setManageOpen] = useState(false);
  const manageRef = useRef<HTMLDivElement>(null);

  const active =
    pathname.startsWith("/app/dashboard") ||
    pathname.startsWith("/app/categories")
      ? "home"
      : pathname.startsWith("/app/reports")
        ? "reports"
        : pathname.startsWith("/app/entries") ||
            pathname.startsWith("/app/transactions") ||
            pathname.startsWith("/app/cards") ||
            pathname.startsWith("/app/loans") ||
            pathname.startsWith("/app/projects") ||
            pathname.startsWith("/app/budgets") ||
            pathname.startsWith("/app/accounts") ||
            pathname.startsWith("/app/investments") ||
            pathname.startsWith("/app/bills")
          ? "manage"
          : pathname.startsWith("/app/profile") || pathname.startsWith("/app/family")
            ? "profile"
            : "home";

  useEffect(() => {
    if (!manageOpen) return;
    function handleClick(e: MouseEvent) {
      if (manageRef.current && !manageRef.current.contains(e.target as Node)) {
        setManageOpen(false);
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") setManageOpen(false);
    }
    document.addEventListener("mousedown", handleClick);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleClick);
      document.removeEventListener("keydown", handleKey);
    };
  }, [manageOpen]);

  const nav = [
    { key: "home", label: "Home", icon: IconHome, href: "/app/dashboard" },
    { key: "reports", label: "Reports", icon: IconChartBar, href: "/app/reports" },
    { key: "manage", label: "Manage", icon: IconFolder },
    { key: "profile", label: "Profile", icon: IconUser, href: "/app/profile" },
  ];

  if (bare) return <>{children}</>;

  return (
    <>
      {children}

      {adding && <AddTransactionSheet onClose={() => setAdding(false)} />}

      {/* Mockup 35 dims the page behind the Manage menu. */}
      {manageOpen && (
        <div
          className="fixed inset-0 z-30"
          style={{ background: "rgba(0,0,0,0.18)" }}
          onClick={() => setManageOpen(false)}
          aria-hidden="true"
        />
      )}

      <nav className="bottom-nav">
        {/* Links, not buttons with router.push: a Link lets Next fetch the
            screen in the background while the nav is on screen, so the tap
            itself has almost nothing left to wait for. */}
        {nav.slice(0, 2).map((item) => {
          const Icon = item.icon;
          const isActive = active === item.key;
          return (
            <Link
              key={item.key}
              href={item.href!}
              className={`nav-item ${isActive ? "active" : ""}`}
            >
              <Icon size={20} stroke={1.8} />
              {item.label}
            </Link>
          );
        })}

        <button
          type="button"
          className="nav-add"
          aria-label="Add transaction"
          onClick={() => setAdding(true)}
        >
          <IconPlus size={18} stroke={2.5} />
        </button>

        {nav.slice(2).map((item) => {
          const Icon = item.icon;
          const isActive = active === item.key;

          if (item.key === "manage") {
            return (
              <div key="manage" ref={manageRef} className="relative" style={{ zIndex: 60 }}>
                <button
                  type="button"
                  className={`nav-item ${isActive ? "active" : ""}`}
                  onClick={() => setManageOpen((v) => !v)}
                >
                  <Icon size={20} stroke={1.8} />
                  {item.label}
                </button>
                {manageOpen && (
                  <div className="manage-menu">
                    {MANAGE.map((m) => (
                      <Link
                        key={m.href}
                        href={m.href}
                        className="manage-menu-item"
                        onClick={() => setManageOpen(false)}
                      >
                        <m.icon size={17} stroke={1.8} />
                        {m.label}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            );
          }

          return (
            <Link
              key={item.key}
              href={item.href!}
              className={`nav-item ${isActive ? "active" : ""}`}
            >
              <Icon size={20} stroke={1.8} />
              {item.label}
            </Link>
          );
        })}
      </nav>
    </>
  );
}