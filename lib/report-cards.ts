/** The cards the report is made of, and the order they come in by default.
 *  Kept out of the client component so the print page can read it too. */
export const CARD_NAMES: Record<string, string> = {
  stand: "Where we stand",
  series: "Income against expenses",
  essential: "Family: essential or not",
  categories: "What it went on",
  pace: "Budget pace",
  who: "Who spent it",
  small: "The small spends",
  interest: "Interest",
  sources: "Where it came from",
  projects: "Projects",
  personal: "Personal spending",
  transfers: "Moved between you",
};

export const DEFAULT_ORDER = [
  "stand",
  "series",
  "essential",
  "categories",
  "pace",
  "who",
  "personal",
  "small",
  "interest",
  "sources",
  "projects",
  "transfers",
];

/** A month's money out, in the parts that are never added together. */
export function outParts(m: { expense: number; family: number; personal: number }) {
  return [
    { value: m.family, color: OUT.family },
    { value: m.personal, color: OUT.personal },
    { value: Math.max(0, m.expense - m.family - m.personal), color: OUT.other },
  ];
}

/** A spend under this many rupees is a small one. */
export const SMALL_SPEND = 200;

export const SERIES = ["#2a6fc0", "#d4621f", "#0e9b7d", "#c79a3a", "#8a52c8", "#c2577f"];

/** Which part of the money out a colour stands for. */
export const OUT = { family: "#b0562f", personal: "#8a52c8", other: "#b4b0a6" };

export const OTHER = "#b4b0a6";
