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

/** The chart palette. Deliberately the same whatever theme the app is in:
 *  a colour here means a person or a category, and that meaning should not
 *  change when someone switches to the dark or the grey look. The first two
 *  match --p1 and --p2, so a person keeps their colour across the app. */
export const SERIES = ["#0b6fa4", "#0e8a6a", "#d98324", "#7a5af8", "#c2577f", "#4b9fd1"];

/** Which part of the money out a colour stands for. */
export const OUT = { family: "#0b6fa4", personal: "#7a5af8", other: "#9aa7b2" };

export const OTHER = "#9aa7b2";
