import {
  getTerminalColorMode,
  oklchColor,
  styleText,
  type Color,
  type TerminalColorMode,
} from "@earendil-works/pi-tui";
import { nonEmpty } from "../utils/strings";

/**
 * Badges for the two facts that tell variants of one model apart: the
 * quantization (`FITQ-4.0bpw`, `UD-IQ4_XS`) and the engine serving it
 * (`maya`, `llama.cpp`, `strata`, …).
 *
 * Both are drawn as a plate — a coloured background with dark ink — so they
 * read as their own field next to the model's name instead of as more name.
 * The engine owns the hue; the quant stays neutral so a row never turns into
 * a rainbow, and an engine we have no colour for gets a stable hue derived
 * from its name (same engine, same colour, every run).
 */

/** Light plate, dark ink: legible on both light and dark terminal themes. */
const PLATE_LIGHTNESS = 0.84;
const PLATE_CHROMA = 0.11;
const INK_LIGHTNESS = 0.24;
const INK_CHROMA = 0.06;

/** Hue (OKLCH degrees) per engine, keyed by the normalized engine name. */
const ENGINE_HUES: Readonly<Record<string, number>> = {
  maya: 300,
  llamacpp: 250,
  strata: 190,
  magnitude: 70,
  sdcpp: 350,
  stablediffusioncpp: 350,
  rembg: 140,
  inpaint: 165,
  whispercpp: 25,
  transcribecpp: 45,
};

/** The quant badge is deliberately colourless: the engine carries the hue. */
const QUANT_HUE = 0;
const QUANT_CHROMA = 0.01;

/** Lowercase alphanumerics only, so `llama.cpp` and `llamacpp` are one engine. */
function normalize(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

/** FNV-1a over the normalized name — a stable hue for an unknown engine. */
function hashHue(name: string): number {
  let hash = 2166136261;
  for (const char of name) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash % 360;
}

/**
 * Hue of an engine's badge.
 *
 * @param engine — Engine name as the server reports it.
 * @returns Hue in OKLCH degrees.
 */
export function engineHue(engine: string): number {
  const key = normalize(engine);
  return ENGINE_HUES[key] ?? hashHue(key);
}

function plate(hue: number, chroma: number): { bg: Color; fg: Color } {
  return {
    bg: oklchColor(PLATE_LIGHTNESS, chroma, hue),
    fg: oklchColor(INK_LIGHTNESS, Math.min(INK_CHROMA, chroma), hue),
  };
}

function badge(
  text: string,
  hue: number,
  chroma: number,
  mode: TerminalColorMode,
): string {
  const { bg, fg } = plate(hue, chroma);
  return styleText(` ${text} `, { bg, fg }, mode);
}

/**
 * Quantization badge — neutral plate, empty string when unknown.
 *
 * @param quant — Quantization of the variant.
 * @param mode — Terminal colour mode; detected when omitted.
 */
export function quantBadge(
  quant?: string,
  mode: TerminalColorMode = getTerminalColorMode(),
): string {
  const value = nonEmpty(quant);
  return value ? badge(value, QUANT_HUE, QUANT_CHROMA, mode) : "";
}

/**
 * Engine badge — coloured plate, empty string when unknown.
 *
 * @param engine — Engine name.
 * @param mode — Terminal colour mode; detected when omitted.
 */
export function engineBadge(
  engine?: string,
  mode: TerminalColorMode = getTerminalColorMode(),
): string {
  const value = nonEmpty(engine);
  return value ? badge(value, engineHue(value), PLATE_CHROMA, mode) : "";
}

/**
 * Both badges, quant first, space-separated; empty when neither is known.
 *
 * @param quant — Quantization of the variant.
 * @param engine — Engine name.
 * @param mode — Terminal colour mode; detected when omitted.
 */
export function modelBadges(
  quant?: string,
  engine?: string,
  mode: TerminalColorMode = getTerminalColorMode(),
): string {
  const badges = [quantBadge(quant, mode), engineBadge(engine, mode)].filter(
    (rendered) => rendered.length > 0,
  );
  return badges.join(" ");
}
