import BrandMark from "@/components/brand-mark";
import Link from "next/link";
import {
  IconList,
  IconWallet,
  IconFolderOpen,
  IconBuildingBank,
  IconCreditCard,
  IconScale,
  IconPig,
  IconReceipt,
  IconTag,
  IconUsers,
  IconChevronRight,
} from "@tabler/icons-react";

/** Everything that is not Home, Reports or you. A plain menu, grouped so the
 *  thing being looked for is found by where it sits rather than by reading
 *  every line. No figures here on purpose: this screen should open at once. */

const GROUPS: {
  title: string;
  items: { href: string; label: string; note: string; icon: typeof IconList }[];
}[] = [
  {
    title: "Money",
    items: [
      { href: "/app/entries", label: "Entries", note: "Everything either of you logged", icon: IconList },
      { href: "/app/budgets", label: "Budgets", note: "The monthly one and the specific ones", icon: IconWallet },
      { href: "/app/projects", label: "Projects", note: "A poultry batch, a trip", icon: IconFolderOpen },
    ],
  },
  {
    title: "Where it sits",
    items: [
      { href: "/app/accounts", label: "Accounts", note: "Bank balances", icon: IconBuildingBank },
      { href: "/app/cards", label: "Cards", note: "What is owed and when", icon: IconCreditCard },
      { href: "/app/loans", label: "Loans", note: "Given and taken, with interest", icon: IconScale },
      { href: "/app/investments", label: "Investments", note: "What you have put in", icon: IconPig },
    ],
  },
  {
    title: "Setting up",
    items: [
      { href: "/app/bills", label: "Bills", note: "Things due every month", icon: IconReceipt },
      { href: "/app/family/categories", label: "Categories", note: "Names, order, essential or not", icon: IconTag },
      { href: "/app/family/members", label: "Family", note: "Who is in it, and what they can see", icon: IconUsers },
    ],
  },
];

export default function ManagePage() {
  return (
    <div className="pb-6">
      <div className="flex items-center justify-between gap-3 px-4 pt-5 pb-1">
        <div className="min-w-0">
          <p className="text-[12.5px] font-semibold t-secondary">Everything else</p>
          <h1 className="text-[19px] font-extrabold">Manage</h1>
        </div>
        <BrandMark />
      </div>

      {GROUPS.map((group) => (
        <div key={group.title}>
          <div className="section-label">{group.title}</div>
          <div className="mx-4 rows">
            {group.items.map((item) => {
              const Icon = item.icon;
              return (
                <Link key={item.href} href={item.href} className="row">
                  <span className="row-icon">
                    <Icon size={18} stroke={1.8} />
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-[14.5px] font-semibold">{item.label}</span>
                    <span className="block text-[12px] font-medium t-secondary mt-0.5">
                      {item.note}
                    </span>
                  </span>
                  <IconChevronRight size={17} stroke={2} className="t-tertiary shrink-0" />
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
