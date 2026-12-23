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
