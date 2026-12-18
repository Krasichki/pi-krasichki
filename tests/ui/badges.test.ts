import { describe, expect, it } from "vitest";
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import {
  engineBadge,
  engineHue,
  modelBadges,
  quantBadge,
} from "../../src/ui/badges";

describe("badges", () => {
  describe("quantBadge", () => {
    it("renders the quant as a padded, coloured plate", () => {
      const badge = quantBadge("FITQ-4.0bpw", "truecolor");

      expect(stripTerminalSequences(badge)).toBe(" FITQ-4.0bpw ");
      expect(badge).toContain("\u001b[");
      // ANSI costs no columns: the plate pads like plain text.
      expect(visibleWidth(badge)).toBe(" FITQ-4.0bpw ".length);
    });

    it("is empty when the quant is unknown or blank", () => {
      expect(quantBadge(undefined, "truecolor")).toBe("");
      expect(quantBadge("   ", "truecolor")).toBe("");
    });
  });

  describe("engineBadge", () => {
    it("renders the engine as a padded plate", () => {
      expect(stripTerminalSequences(engineBadge("maya", "truecolor"))).toBe(
        " maya ",
      );
    });

    it("is empty when the engine is unknown", () => {
      expect(engineBadge(undefined, "truecolor")).toBe("");
    });

    it("paints the engine, not the quant", () => {
      // Same text, different role: the engine plate carries the hue.
      expect(engineBadge("maya", "truecolor")).not.toBe(
        quantBadge("maya", "truecolor"),
      );
    });
  });

  describe("engineHue", () => {
    it("gives every known engine its own hue", () => {
      const hues = ["maya", "llama.cpp", "strata", "magnitude", "sdcpp"].map(
        engineHue,
      );

      expect(new Set(hues).size).toBe(hues.length);
    });

    it("treats punctuation and case as the same engine", () => {
      expect(engineHue("llama.cpp")).toBe(engineHue("llamacpp"));
      expect(engineHue("Stable-Diffusion.cpp")).toBe(engineHue("sdcpp"));
    });

    it("derives a stable hue for an engine it does not know", () => {
      const hue = engineHue("brand-new-engine");

      expect(hue).toBe(engineHue("brand-new-engine"));
      expect(hue).toBeGreaterThanOrEqual(0);
      expect(hue).toBeLessThan(360);
    });
  });

  describe("modelBadges", () => {
    it("joins the quant and the engine, quant first", () => {
      expect(
        stripTerminalSequences(modelBadges("IQ4_XS", "maya", "truecolor")),
      ).toBe(" IQ4_XS   maya ");
    });

    it("shows whichever one is known", () => {
      expect(stripTerminalSequences(modelBadges("IQ4_XS", undefined))).toBe(
        " IQ4_XS ",
      );
      expect(stripTerminalSequences(modelBadges(undefined, "maya"))).toBe(
        " maya ",
      );
    });

    it("is empty when neither is known", () => {
      expect(modelBadges(undefined, undefined, "truecolor")).toBe("");
    });
  });
});
