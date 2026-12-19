/**
 * The structure of the server's /v1/models endpoint
 *
 * In single mode, the `models` property is not returned
 * In router mode, everything is used
 */
export interface ModelsEndpoint {
  models?: ModelProperty[];
  object: string;
  data: DataProperty[];
}

export interface ModelProperty {
  name: string;
  model: string;
  modified_at: string;
  size: string;
  digest: string;
  type: string;
  description: string;
  tags: string[];
  capabilities: string[];
  parameters: string;
  details: {
    parent_model: string;
    format: string;
    family: string;
    families: string[];
    parameter_size: string;
    quantization_level: string;
  };
}

export interface DataProperty {
  id: string;
  aliases?: string[];
  tags?: string[];
  object: string;
  owned_by: string;
  created: number;
  status?: StatusProperty;
  architecture?: ArchitectureProperty;
  /**
   * Modalities at the top level of the entry — the shape the platform's own
   * catalog uses. Read when `architecture` is absent, so a server that
   * speaks either dialect is understood.
   */
  input_modalities?: Modality[];
  output_modalities?: Modality[];
  source?: string;
  can_remove?: boolean;
  need_download?: boolean;
  meta?: MetaProperty;
  /** Platform gateway: human-readable model name. */
  name?: string;
  /** Platform gateway: model family (`llm`, `image`, ...). */
  kind?: string;
  /** Platform gateway: serving engine (`llamacpp`, `sdcpp`, ...). */
  engine?: string;
  /**
   * Platform gateway: the engine implementation behind `engine`
   * (`maya`, `magnitude`, `strata`, `llama.cpp`). More specific than
   * `engine`, so it is what a badge shows when both are present.
   */
  implementation?: string;
  /**
   * Platform gateway: quantization of this variant (`FITQ-4.0bpw`,
   * `UD-IQ4_XS`). A field of its own — never part of `name`.
   */
  quant?: string;
  /** Platform gateway: context window the platform promises. */
  context_length?: number;
  /** Platform gateway: context window of the node's current preset. */
  ctx_size?: number;
  /** Platform gateway: how many nodes can serve the model right now. */
  nodes?: number;
  /**
   * Platform gateway: `hot` (answers now), `cold` (loaded on request) or
   * `offline` (no online node holds it).
   */
  state?: "hot" | "cold" | "offline" | string;
}

interface StatusProperty {
  value: string;
  args: string[];
  preset: string;
  exit_code?: number;
  failed?: boolean;
}

/** What a model accepts or produces, as a server names it. */
export type Modality = "text" | "image" | "audio";

/** The OpenAI-shaped modalities of a model list entry. */
export interface ArchitectureProperty {
  input_modalities?: Modality[];
  output_modalities?: Modality[];
}

interface MetaProperty {
  vocab_type: number;
  n_vocab: number;
  n_ctx: number;
  n_ctx_train: number;
  n_embd: number;
  n_params: number;
  size: number;

  // llama-swap extension
  llamaswap?: {
    aliases: string[];
    type: string;
    reasoning_effort_levels?: string[];
    reasoning_effort_default?: string;
    supports_reasoning?: boolean;
    supports_enable_thinking?: boolean;
  };
}
