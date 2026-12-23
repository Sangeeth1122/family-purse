"use client";

import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  IconHome,
  IconChartBar,
  IconFolder,
  IconUser,
  IconPlus,
  IconCreditCard,
  IconScale,
  IconFolderOpen,
  IconWallet,
  IconBuildingBank,
  IconReceipt,
} from "@tabler/icons-react";
import AddTransactionSheet from "@/components/add-transaction-sheet";

export default function PageShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [adding, setAdding] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const manageRef = useRef<HTMLDivElement>(null);

  const active =
    pathname.startsWith("/app/dashboard") ||
    pathname.startsWith("/app/categories") ||
    pathname.startsWith("/app/transactions")
      ? "home"
      : pathname.startsWith("/app/reports")
        ? "reports"
        : pathname.startsWith("/app/cards") ||
            pathname.startsWith("/app/loans") ||
            pathname.startsWith("/app/projects") ||
            pathname.startsWith("/app/budgets") ||
            pathname.startsWith("/app/accounts")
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
                    <Link
                      href="/app/cards"
                      className="manage-menu-item"
                      onClick={() => setManageOpen(false)}
                    >
                      <IconCreditCard size={17} stroke={1.8} />
                      Cards
                    </Link>
                    <Link
                      href="/app/loans"
                      className="manage-menu-item"
                      onClick={() => setManageOpen(false)}
                    >
                      <IconScale size={17} stroke={1.8} />
                      Loans
                    </Link>
                    <Link
                      href="/app/projects"
                      className="manage-menu-item"
                      onClick={() => setManageOpen(false)}
                    >
                      <IconFolderOpen size={17} stroke={1.8} />
                      Projects
                    </Link>
                    <Link
                      href="/app/budgets"
                      className="manage-menu-item"
                      onClick={() => setManageOpen(false)}
                    >
                      <IconWallet size={17} stroke={1.8} />
                      Budgets
                    </Link>
                    <Link
                      href="/app/accounts"
                      className="manage-menu-item"
                      onClick={() => setManageOpen(false)}
                    >
                      <IconBuildingBank size={17} stroke={1.8} />
                      Accounts
                    </Link>
                    <Link
                      href="/app/bills"
                      className="manage-menu-item"
                      onClick={() => setManageOpen(false)}
                    >
                      <IconReceipt size={17} stroke={1.8} />
                      Bills
                    </Link>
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