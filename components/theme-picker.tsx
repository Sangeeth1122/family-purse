"use client";

import { useEffect, useSyncExternalStore } from "react";
import { IconCheck } from "@tabler/icons-react";
import {
  applyTheme,
  readSnapshot,
  saveTheme,
  serverThemeSnapshot,
  subscribeTheme,
  themeSnapshot,
  THEMES,
  type NightMode,
  type ThemeId,
} from "@/lib/theme";
import { Toggle } from "@/components/ui";

/** The theme is this person's own and lives on their device, so two people
 *  sharing a family can run different ones. The choice is read straight from
 *  where it is kept rather than copied into React state, so the phone turning
 *  dark and another tab changing the theme both land here on their own. */
export default function ThemePicker() {
  const snapshot = useSyncExternalStore(
    subscribeTheme,
    themeSnapshot,
    serverThemeSnapshot,
  );
  const { theme, night } = readSnapshot(snapshot);

  // Keep what is on screen in step with what was just read.
  useEffect(() => {
    applyTheme(theme, night);
  }, [theme, night]);

  function choose(next: ThemeId) {
    saveTheme(next, night);
  }

  function setFollow(on: boolean) {
    const next: NightMode = on ? "auto" : "off";
    saveTheme(theme, next);
  }

  const current = THEMES.find((t) => t.id === theme) ?? THEMES[0];

  return (
    <>
      <div className="hero mx-4 mb-2.5">
        <div className="text-[12px] font-semibold hero-soft">Using now</div>
        <div className="text-[20px] font-extrabold mt-0.5">{current.name}</div>
        <p className="text-[12.5px] font-semibold hero-soft mt-1 leading-snug">
          Your choice is yours alone. Anyone else in the family can run a different one.
        </p>
      </div>

      <div className="mx-4 rows mb-2.5">
        {THEMES.map((t) => (
          <button
            key={t.id}
            type="button"
            className="row"
            aria-pressed={theme === t.id}
            onClick={() => choose(t.id)}
          >
            <span
              className="flex items-center gap-1 px-2.5 py-2 rounded-xl shrink-0"
              style={{ background: "var(--track)" }}
              aria-hidden="true"
            >
              {t.swatch.map((c) => (
                <span key={c} className="w-3 h-3 rounded-full" style={{ background: c }} />
              ))}
            </span>
            <span className="flex-1 min-w-0 text-left">
              <span className="block text-[14.5px] font-semibold">{t.name}</span>
              <span className="block text-[12px] font-medium t-secondary mt-0.5">{t.note}</span>
            </span>
            <span
              className="w-6 h-6 rounded-full flex items-center justify-center shrink-0"
              style={{
                background: theme === t.id ? "var(--ink)" : "transparent",
                border: theme === t.id ? "none" : "1.5px solid var(--track)",
                color: "var(--on-ink)",
              }}
            >
              {theme === t.id && <IconCheck size={14} stroke={3} />}
            </span>
          </button>
        ))}
      </div>

      <div className="card mx-4 px-4 py-1">
        <Toggle
          label="Follow my phone at night"
          hint="Switches to the dark version of your theme when your phone does."
          on={night === "auto"}
          onChange={setFollow}
        />
      </div>

      <p className="px-5 pt-4 text-[12.5px] font-medium t-tertiary leading-relaxed">
        Saved on this device. If you use Family Purse on another phone or computer, set it
        there too.
      </p>
    </>
  );
}
