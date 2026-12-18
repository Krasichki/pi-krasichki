import type {
  ModelCost,
  OpenAICompletionsCompat,
  SamplingParams,
  SamplingParamsByThinkingLevel,
} from "@earendil-works/pi-ai";

/**
 * Minimal chat model config matching Pi's ProviderChatModelConfig shape.
 * Defined locally because ProviderChatModelConfig is not exported from
 * the public entry point of @earendil-works/pi-coding-agent.
 */
export interface ChatModelConfig {
  id: string;
  name: string;
  /**
   * Short note pi's model lists show next to the model and search:
   * the quantization and the engine (`FITQ-4.0bpw · maya`).
   */
  label?: string;
  reasoning: boolean;
  thinkingLevelMap: Record<string, string | null>;
  input: ("text" | "image")[];
  contextWindow: number;
  cost: ModelCost;
  maxTokens: number;
  compat?: Partial<OpenAICompletionsCompat>;
  samplingParams?: SamplingParams;
  samplingParamsByThinkingLevel?: SamplingParamsByThinkingLevel;
}

/**
 * Image-generation model config matching Pi's ProviderImageModelConfig.
 *
 * `type: "image"` is what keeps a model out of the agent's model list: pi
 * lists chat models only, and reaches these through `generateImages()`.
 */
export interface ImageModelConfig {
  id: string;
  name: string;
  /** Short note pi shows next to the model: quant and engine. */
  label?: string;
  type: "image";
  /** Images API id — see `IMAGE_API`. */
  api: string;
  input: ("text" | "image")[];
  output: ("text" | "image")[];
  cost: ModelCost;
}

/**
 * What a model is registered with, or `undefined` when pi has no use for
 * it (a background-removal or transcription model is neither).
 */
export type KrasichkiModelConfig = ChatModelConfig | ImageModelConfig;
