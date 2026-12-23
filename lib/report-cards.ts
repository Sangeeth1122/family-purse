/** The cards the report is made of, and the order they come in by default.
 *  Kept out of the client component so the print page can read it too. */
export const CARD_NAMES: Record<string, string> = {
  stand: "Where we stand",
  series: "Income against expenses",
  essential: "Essential or not",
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
  "small",
  "interest",
  "sources",
  "projects",
  "personal",
  "transfers",
];

/** A spend under this many rupees is a small one. */
export const SMALL_SPEND = 200;

export const SERIES = ["#2a6fc0", "#d4621f", "#0e9b7d", "#c79a3a", "#8a52c8", "#c2577f"];

export const OTHER = "#b4b0a6";
