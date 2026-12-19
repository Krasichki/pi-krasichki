import type { ModelCost } from "@earendil-works/pi-ai";
import { IMAGE_API } from "../constants";
import { Status } from "../enums/status";
import { DataProperty } from "../interfaces/endpoints/models";
import type {
  ChatModelConfig,
  ImageModelConfig,
  KrasichkiModelConfig,
} from "../interfaces/chatModelConfig";
import type { ModelRole, Server } from "../servers/server";
import { resolveModalities } from "../utils/modalities";
import { formatModelMeta } from "../utils/modelMeta";

/**
 * Lightweight data carrier for a model served by a node.
 *
 * All HTTP, status, and configuration logic is delegated to its
 * {@link Server} — this class is mode-agnostic and identical across
 * all server types.
 */
export class Model {
  constructor(
    public readonly data: DataProperty,
    public readonly server: Server,
  ) {}

  private readonly labelIcons: Record<Status, string> = {
    [Status.LOADED]: "🟢",
    [Status.LOADING]: "🟡",
    [Status.FAILED]: "🔴",
    [Status.SLEEPING]: "🔵",
    [Status.UNLOADED]: "⚪",
    [Status.UNMANAGED]: "🟣",
  };

  /** Unique identifier of the model. */
  get id(): string {
    return this.data.id;
  }

  /** Display name (resolved by the server). */
  get name(): string {
    return this.server.getModelName(this);
  }

  /**
   * Quantization of this variant (`FITQ-4.0bpw`, `UD-IQ4_XS`) — its own
   * field, never part of {@link name}. `undefined` when unknown.
   */
  get quant(): string | undefined {
    return this.server.getModelQuant(this);
  }

  /**
   * Engine serving this variant (`maya`, `llama.cpp`, `strata`, …) — its own
   * field, never part of {@link name}. `undefined` when unknown.
   */
  get engine(): string | undefined {
    return this.server.getModelEngine(this);
  }

  /**
   * What this variant is for: a chat model, an image model, or neither.
   *
   * An image model is registered with `type: "image"`, which is what keeps
   * it out of the agent's model list; a model that is neither is not
   * registered at all.
   */
  get role(): ModelRole {
    return this.server.getModelRole(this);
  }

  /** Server URL this model belongs to. */
  get serverUrl(): string {
    return this.server.baseUrl;
  }

  /** Server provider ID. */
  get serverId(): string {
    return this.server.providerId;
  }

  /** Whether the model is a reasoning model (resolved by the server). */
  get reasoning(): boolean {
    return this.server.isReasoning(this.id);
  }

  /** Current load status of the model. */
  async getStatus(): Promise<Status> {
    return this.server.getModelStatus(this.id);
  }

  /**
   * Returns a label for the model selection screen.
   * @returns A label structured as "<icon> <name>"
   */
  async getLabel(): Promise<string> {
    const status = await this.getStatus();
    return `${this.labelIcons[status]} ${this.name}`;
  }

  /**
   * Returns human-readable information about the model.
   * @returns A string with the model information
   */
  async getInfo(): Promise<string> {
    const messages = [
      `Server       : ${this.serverUrl}`,
      `Mode         : ${this.server.mode}`,
      `ID           : ${this.id}`,
      `Model        : ${this.name}`,
      `Quantization : ${this.quant ?? "-"}`,
      `Engine       : ${this.engine ?? "-"}`,
      `Reasoning    : ${this.reasoning}`,
      `Capabilities : ${(await this.getCapabilities()).join(", ")}`,
      `Context size : ${await this.getContextSize()}`,
      `Status       : ${await this.getStatus()}`,
    ];

    return `${messages.join("\n")}\n`;
  }

  /** Capabilities of the model (text, image, or both). */
  async getCapabilities(): Promise<("text" | "image")[]> {
    return this.server.getCapabilities(this.id);
  }

  /** Context size in tokens. */
  async getContextSize(): Promise<number> {
    return this.server.getContextSize(this.id);
  }

  /**
   * Converts the model into a configuration object used by Pi.
   *
   * @returns A chat config, an image config, or `undefined` for a model pi
   *   has no use for (background removal, transcription, inpainting) — those
   *   are left unregistered instead of being offered as broken chat models.
   */
  async toProviderConfig(): Promise<KrasichkiModelConfig | undefined> {
    const role = this.role;
    if (role === "other") return undefined;

    const override = this.server.findOverrideForModel(this.id) ?? {};

    const userCost = override.cost ?? {};
    const cost: ModelCost = {
      input: userCost.input ?? 0,
      output: userCost.output ?? 0,
      cacheRead: userCost.cacheRead ?? 0,
      cacheWrite: userCost.cacheWrite ?? 0,
    };

    // pi shows `label` next to the model in its own lists and searches it,
    // so the quant and the engine stay out of the name and still show up.
    const meta = formatModelMeta(this.quant, this.engine);

    if (role === "image") {
      // What the entry says the model accepts: `["text"]` for a
      // text-to-image model, `["text", "image"]` for one that edits a frame.
      const image: ImageModelConfig = {
        id: this.id,
        name: this.name,
        type: "image",
        api: IMAGE_API,
        input: resolveModalities(this.data).input,
        output: ["image"],
        cost,
      };
      if (meta) image.label = meta;
      return image;
    }

    const input = override.capabilities ?? (await this.getCapabilities());
    const contextWindow =
      override.contextSize && override.contextSize > 0
        ? override.contextSize
        : await this.getContextSize();
    const maxTokens = this.getMaxTokens(contextWindow);
    const thinkingLevelMap = await this.getThinkingLevelMap();

    const response: ChatModelConfig = {
      id: this.id,
      name: this.name,
      reasoning: this.reasoning,
      thinkingLevelMap,
      input,
      contextWindow,
      cost,
      maxTokens,
    };

    if (meta) response.label = meta;

    if (override.compat) {
      response.compat = override.compat;
    }
    if (override.samplingParams) {
      response.samplingParams = override.samplingParams;
    }
    if (override.samplingParamsByThinkingLevel) {
      response.samplingParamsByThinkingLevel =
        override.samplingParamsByThinkingLevel;
    }

    return response;
  }

  /** Thinking level map for the model */
  private async getThinkingLevelMap(): Promise<Record<string, string | null>> {
    return this.server.getThinkingLevelMap(this.id);
  }

  /** Maximum number of tokens the model can generate. */
  private getMaxTokens(contextSize: number): number {
    return this.server.getMaxTokens(this.id, contextSize);
  }

  /** Load the model on the server. */
  async load(): Promise<void> {
    await this.server.loadModel(this.id);
  }

  /** Unload the model from the server. */
  async unload(): Promise<void> {
    await this.server.unloadModel(this.id);
  }
}
