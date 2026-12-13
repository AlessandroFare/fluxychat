import { describe, expect, it } from "vitest";
import {
  FLUXY_THEME_IDS,
  FLUXY_THEMES,
  fluxyThemeClassName,
  getFluxyThemeCss,
} from "./index";

describe("fluxy themes", () => {
  it("defines four presets", () => {
    expect(FLUXY_THEME_IDS).toHaveLength(4);
    for (const id of FLUXY_THEME_IDS) {
      expect(FLUXY_THEMES[id]["--fluxy-bubble-sent-bg"]).toBeTruthy();
    }
  });

  it("generates CSS class blocks", () => {
    const css = getFluxyThemeCss("brand");
    expect(css).toContain(".fluxy-theme-brand");
    expect(css).toContain("--fluxy-bubble-sent-bg");
  });

  it("uses stable class names", () => {
    expect(fluxyThemeClassName("minimal")).toBe("fluxy-theme-minimal");
  });

  it("keeps sent bubble and primary button text at WCAG AA contrast", () => {
    const luminance = (hex: string): number => {
      const channels = [1, 3, 5].map((i) => {
        const v = parseInt(hex.slice(i, i + 2), 16) / 255;
        return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
    };
    const contrast = (a: string, b: string): number => {
      const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    };
    for (const id of FLUXY_THEME_IDS) {
      const theme = FLUXY_THEMES[id];
      expect(
        contrast(theme["--fluxy-bubble-sent-text"], theme["--fluxy-bubble-sent-bg"]),
        `${id} sent bubble`,
      ).toBeGreaterThanOrEqual(4.5);
      if (theme["--fluxy-btn-primary-bg"] && theme["--fluxy-btn-primary-text"]) {
        expect(
          contrast(theme["--fluxy-btn-primary-text"], theme["--fluxy-btn-primary-bg"]),
          `${id} primary button`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
