export type ThemePreference = "dark" | "light" | "system";
export type ResolvedTheme = Exclude<ThemePreference, "system">;

const THEME_STORAGE_KEY = "jarvis.theme";
type ThemeStorage = Pick<Storage, "getItem" | "setItem">;

export function resolveThemePreference(
  preference: ThemePreference,
  prefersDark: boolean,
): ResolvedTheme {
  if (preference === "system") return prefersDark ? "dark" : "light";
  return preference;
}

export function readStoredThemePreference(storage?: ThemeStorage): ThemePreference | null {
  try {
    const target = storage ?? window.localStorage;
    const value = target.getItem(THEME_STORAGE_KEY);
    return value === "dark" || value === "light" || value === "system" ? value : null;
  } catch (error) {
    console.warn("The saved JARVIS theme preference could not be read.", error);
    return null;
  }
}

export function saveStoredThemePreference(
  preference: ThemePreference,
  storage?: ThemeStorage,
): void {
  try {
    const target = storage ?? window.localStorage;
    target.setItem(THEME_STORAGE_KEY, preference);
  } catch (error) {
    console.warn("The JARVIS theme preference could not be saved in this browser.", error);
  }
}
