import type { InvestmentKind } from "@/lib/types";

export const INVESTMENT_KINDS: { id: InvestmentKind; label: string }[] = [
  { id: "sip", label: "SIP" },
  { id: "rd", label: "RD" },
  { id: "gold", label: "Gold" },
  { id: "deposit", label: "Deposit" },
  { id: "chit", label: "Chit" },
  { id: "other", label: "Other" },
];

export const kindLabel = (k: InvestmentKind) => INVESTMENT_KINDS.find((x) => x.id === k)?.label ?? "Other";
