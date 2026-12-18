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
