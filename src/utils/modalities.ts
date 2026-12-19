import type {
  DataProperty,
  Modality,
} from "../interfaces/endpoints/models";

/**
 * What a model list entry says the model accepts and produces, reduced to
 * the modalities pi can act on.
 */
export interface ModelModalities {
  input: ("text" | "image")[];
  output: ("text" | "image")[];
}

/**
 * Reads what a model list entry accepts and produces.
 *
 * `architecture` first (the OpenAI shape), then the top-level fields the
 * platform catalog uses — a server that speaks either dialect is
 * understood. Words pi has no counterpart for (`audio`) are dropped, and an
 * entry that names nothing is text in, text out: silence is not vision.
 *
 * @param entry — The `/v1/models` entry of the model.
 * @returns The modalities pi can act on, never empty.
 */
export function resolveModalities(entry?: DataProperty): ModelModalities {
  return {
    input: supported(entry?.architecture?.input_modalities ?? entry?.input_modalities),
    output: supported(
      entry?.architecture?.output_modalities ?? entry?.output_modalities,
    ),
  };
}

/**
 * True when the entry names what the model produces. An empty list is not a
 * statement — the server simply said nothing.
 *
 * @param entry — The `/v1/models` entry of the model.
 */
export function reportsOutput(entry?: DataProperty): boolean {
  const raw = entry?.architecture?.output_modalities ?? entry?.output_modalities;
  return Array.isArray(raw) && raw.length > 0;
}

function supported(mods?: Modality[]): ("text" | "image")[] {
  const out = mods?.filter(
    (m): m is "text" | "image" => m === "text" || m === "image",
  );
  return out?.length ? out : ["text"];
}
