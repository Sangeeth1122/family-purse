/** The three looks the app ships with, and night mode.
 *
 *  A theme is only a set of CSS variables (see the top of app/globals.css).
 *  Nothing here knows about any particular screen, so adding a fourth theme
 *  means adding a palette there and a line here.
 *
 *  The choice is each person's own and lives on their device, so two people
 *  sharing a family can run different themes. */

export type ThemeId = "ocean" | "sage" | "mono";
export type NightMode = "auto" | "off";

export const THEME_KEY = "fp:theme";
export const NIGHT_KEY = "fp:night";

export const THEMES: {
  id: ThemeId;
  name: string;
  note: string;
  /** Hero, first person, second person — shown as three dots. */
  swatch: [string, string, string];
}[] = [
  {
    id: "ocean",
    name: "Deep ocean",
    note: "Calm blue, warm amber",
    swatch: ["#0b6fa4", "#0e8a6a", "#ffc46b"],
  },
  {
    id: "sage",
    name: "Pastel sage",
    note: "Soft green, dark text",
    swatch: ["#d9e8df", "#3c7a63", "#9a5324"],
  },
  {
    id: "mono",
    name: "Monochrome",
    note: "Black, white and grey",
    swatch: ["#1b1d23", "#767e8c", "#e4e6ea"],
  },
];

export function isTheme(v: unknown): v is ThemeId {
  return v === "ocean" || v === "sage" || v === "mono";
}

export function readTheme(): ThemeId {
  if (typeof window === "undefined") return "ocean";
  const v = window.localStorage.getItem(THEME_KEY);
  return isTheme(v) ? v : "ocean";
}

export function readNight(): NightMode {
  if (typeof window === "undefined") return "auto";
  return window.localStorage.getItem(NIGHT_KEY) === "off" ? "off" : "auto";
}

/** Put the choice on <html> and keep the browser chrome the same colour. */
export function applyTheme(theme: ThemeId, night: NightMode) {
  const el = document.documentElement;
  el.setAttribute("data-theme", theme);
  const dark =
    night === "auto" && window.matchMedia("(prefers-color-scheme: dark)").matches;
  if (dark) el.setAttribute("data-dark", "1");
  else el.removeAttribute("data-dark");

  const meta = document.querySelector('meta[name="theme-color"]');
  const bg = getComputedStyle(el).getPropertyValue("--bg").trim();
  if (meta && bg) meta.setAttribute("content", bg);
}

export function saveTheme(theme: ThemeId, night: NightMode) {
  window.localStorage.setItem(THEME_KEY, theme);
  window.localStorage.setItem(NIGHT_KEY, night);
  applyTheme(theme, night);
  listeners.forEach((cb) => cb());
}

/** Runs before the first paint, so the page never flashes the wrong colours.
 *  Kept as a string because it has to be inline in the document head. */
export const THEME_SCRIPT = `(function(){try{
var t=localStorage.getItem('${THEME_KEY}');
if(t!=='ocean'&&t!=='sage'&&t!=='mono')t='ocean';
var e=document.documentElement;
e.setAttribute('data-theme',t);
if(localStorage.getItem('${NIGHT_KEY}')!=='off'&&window.matchMedia('(prefers-color-scheme: dark)').matches)
e.setAttribute('data-dark','1');
var m=document.querySelector('meta[name="theme-color"]');
var b=getComputedStyle(e).getPropertyValue('--bg').trim();
if(m&&b)m.setAttribute('content',b);
}catch(e){}})();`;

// --- A small store, so React can read the choice without a setState in an
//     effect. The source of truth is localStorage and the phone's own setting.

type Listener = () => void;
const listeners = new Set<Listener>();

function mq() {
  return window.matchMedia("(prefers-color-scheme: dark)");
}

export function subscribeTheme(cb: Listener) {
  listeners.add(cb);
  // Another tab, and the phone turning dark, both count as a change.
  window.addEventListener("storage", cb);
  mq().addEventListener("change", cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", cb);
    mq().removeEventListener("change", cb);
  };
}

/** "ocean|auto|dark" — one string, so React can tell whether anything moved. */
export function themeSnapshot(): string {
  const night = readNight();
  const dark = night === "auto" && mq().matches;
  return `${readTheme()}|${night}|${dark ? "dark" : "light"}`;
}

export function serverThemeSnapshot(): string {
  return "ocean|auto|light";
}

export function readSnapshot(snapshot: string): { theme: ThemeId; night: NightMode } {
  const [t, n] = snapshot.split("|");
  return {
    theme: isTheme(t) ? t : "ocean",
    night: n === "off" ? "off" : "auto",
  };
}
