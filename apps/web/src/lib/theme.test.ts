import { describe, expect, it, vi } from "vitest";
import {
  readStoredThemePreference,
  resolveThemePreference,
  saveStoredThemePreference,
} from "./theme";

describe("resolveThemePreference", () => {
  it("uses the explicit light or dark preference", () => {
    expect(resolveThemePreference("light", true)).toBe("light");
    expect(resolveThemePreference("dark", false)).toBe("dark");
  });

  it("follows the system preference when selected", () => {
    expect(resolveThemePreference("system", true)).toBe("dark");
    expect(resolveThemePreference("system", false)).toBe("light");
  });
});

describe("stored theme preference", () => {
  it("reads only supported values", () => {
    const storage = { getItem: vi.fn(() => "dark"), setItem: vi.fn() };
    expect(readStoredThemePreference(storage)).toBe("dark");
    expect(readStoredThemePreference({ ...storage, getItem: () => "ultraviolet" })).toBeNull();
  });

  it("persists the selected preference", () => {
    const storage = { getItem: vi.fn(), setItem: vi.fn() };
    saveStoredThemePreference("light", storage);
    expect(storage.setItem).toHaveBeenCalledWith("jarvis.theme", "light");
  });
});
