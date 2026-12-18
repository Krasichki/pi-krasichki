import { nonEmpty } from "./strings";

/**
 * Quantization and engine as one short note — `FITQ-4.0bpw · maya`.
 *
 * Kept out of the display name on purpose: a model's name says what it is,
 * the quant and the engine say which build of it this variant is.
 *
 * @param quant — Quantization of the variant (`FITQ-4.0bpw`, `IQ4_XS`).
 * @param engine — Serving engine (`maya`, `llama.cpp`, `strata`, …).
 * @returns The note, or `undefined` when neither is known.
 */
export function formatModelMeta(
  quant?: string,
  engine?: string,
): string | undefined {
  const parts = [nonEmpty(quant), nonEmpty(engine)].filter(
    (part): part is string => part !== undefined,
  );
  return parts.length > 0 ? parts.join(" · ") : undefined;
}
