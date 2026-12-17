import { createHash } from "node:crypto";
import { ApiClient, RequestPolicy } from "../api/client";
import {
  DEFAULT_WARMUP_TIMEOUT,
  ENDPOINT_PREFIX,
  FALLBACK_CTX,
  NODE_HEADER,
  PLATFORM_PROVIDER_ID,
} from "../constants";
import { Mode } from "../enums/mode";
import { Status } from "../enums/status";
import type { DataProperty } from "../interfaces/endpoints/models";
import type { ServerOptions } from "../interfaces/server";
import { Model } from "../models/model";
import { Server } from "./server";

/**
 * One node of the account, as `/api/v1/nodes` reports it.
 *
 * Only the fields the client needs: the node is addressed through the
 * platform gateway with an `x-node-id` header, so its own `endpoint` stays
 * informational.
 */
export interface PlatformNode {
  /** Stable node identifier — the `x-node-id` value. */
  nodeId: string;
  /** Human-readable node name (`ws.gleb.tv`). */
  name: string;
  /** Node's own address, informational. */
  endpoint?: string;
  /** `online`, `offline` or `draining`. */
  status: string;
}

/**
 * A model that we warmed up ourselves stays reported as loaded for this
 * long: the platform's own `state` only flips once a node reports running
 * models in a heartbeat, which lags behind a completed load. Short on
 * purpose — a node evicts an idle model on its own schedule, and a false
 * "unloaded" costs a one-token warm-up while a false "loaded" costs the
 * user a silent two-minute wait.
 */
const WARM_TTL_MS = 5 * 60_000;

/**
 * Server backed by the krasichki.ru platform gateway.
 *
 * The platform speaks OpenAI under `/v1` and nothing else: there is no
 * `/props`, no `/health` and no `/models/load`. So this class:
 *
 * - resolves status from the `state` field of `/v1/models` (`hot` /
 *   `cold` / `offline`);
 * - loads a model by sending a one-token completion — the gateway picks a
 *   node and the node's llama-swap brings the model up on demand, so the
 *   return of that call *is* the "loaded" signal;
 * - cannot unload: the platform exposes no unload, and a model on a node
 *   is not ours to evict (see {@link unloadModel}).
 */
export class PlatformServer extends Server {
  override mode: Mode = Mode.KRASICHKI;

  /** Models we warmed up in this session: id → epoch ms until which loaded. */
  private readonly warmUntil = new Map<string, number>();

  /**
   * Display name: the override when set, else the platform's `name`
   * (`Qwen4-35B-A3B`), else the id. The platform reports no aliases.
   */
  override getModelName(model: Model): string {
    return (
      this.findOverrideForModel(model.id)?.name ??
      nonEmpty(model.data.name) ??
      model.id
    );
  }

  /**
   * Model status from the platform's `state` field.
   *
   * `hot` — answers now, `cold` — the platform will load it on request,
   * `offline` — no online node holds it, so it is reported as FAILED
   * (retryable) rather than loadable.
   *
   * @param modelId — The model ID to check.
   * @returns The resolved status.
   */
  override async getModelStatus(modelId: string): Promise<Status> {
    const until = this.warmUntil.get(modelId);
    if (until !== undefined && until > this.now()) return Status.LOADED;

    const state = await this.stateOf(modelId);
    if (state === "hot") return Status.LOADED;
    if (state === "cold") return Status.UNLOADED;
    return Status.FAILED;
  }

  /**
   * Loads a model by warming it up through the gateway.
   *
   * The platform has no load endpoint, so a minimal completion is the only
   * way to make it pick a node and start the model. The request blocks
   * until the model answers, which is exactly what we need to wait for.
   *
   * @param modelId — The model to warm up.
   * @throws When the platform refuses the request or the wait times out.
   */
  override async loadModel(modelId: string): Promise<void> {
    if ((await this.getModelStatus(modelId)) === Status.LOADED) return;

    const timeout = await this.warmupTimeout();
    this.apiClient.clearCache();

    let response: Response;
    try {
      response = await this.apiClient.post<Response>(
        `${ENDPOINT_PREFIX}/chat/completions`,
        {
          model: modelId,
          messages: [{ role: "user", content: "ping" }],
          max_tokens: 1,
          stream: false,
        },
        timeout,
        RequestPolicy.Raw,
      );
    } catch (err) {
      if (Server.isTimeout(err)) {
        throw new Error(
          `Model loading timed out after ${timeout} ms: ${modelId}`,
        );
      }
      throw err;
    }

    if (!response.ok) {
      const detail = await errorDetail(response);
      throw new Error(
        `Model loading failed: ${modelId} (HTTP ${response.status}${detail})`,
      );
    }
    // Drain the body so the connection is reusable on keep-alive.
    await response.text().catch(() => undefined);

    this.warmUntil.set(modelId, this.now() + WARM_TTL_MS);
    this.apiClient.clearCache();
  }

  /**
   * Unloading is a no-op: the platform exposes no unload endpoint, and a
   * model on a node is shared with everything else the account runs — it
   * is the platform's call when to evict it, not the client's. Only the
   * local warm-up record is dropped.
   *
   * @param _modelId — The model ID (ignored).
   */
  override async unloadModel(_modelId: string): Promise<void> {
    this.warmUntil.clear();
  }

  /**
   * Capabilities from the override, else `/v1/models` architecture when the
   * platform reports it, else text only. The gateway strips the node's
   * `capabilities`/`architecture` fields today, so the default wins; set
   * `overrides.<model>.capabilities` for a vision model.
   *
   * @param modelId — The model ID to check.
   * @returns The resolved capabilities.
   */
  override async getCapabilities(
    modelId: string,
  ): Promise<("text" | "image")[]> {
    const overridden = this.findOverrideForModel(modelId)?.capabilities;
    if (overridden) return overridden;

    try {
      const entry = await this.entryOf(modelId);
      return Server.resolveInputModalities(
        entry?.architecture?.input_modalities,
      );
    } catch {
      return ["text"];
    }
  }

  /**
   * Every thinking level: the gateway does not report the node's
   * `chat_template_caps`, so there is nothing to narrow against.
   *
   * @param _modelId — The model ID (ignored).
   * @returns A map with every level supported.
   */
  override getThinkingLevelMap(
    _modelId: string,
  ): Promise<Record<string, string | null>> {
    return Promise.resolve(this.defaultThinkingLevelMap());
  }

  /**
   * Context size from the override, else the platform's `context_length`
   * (`ctx_size` is the node's own preset and can be smaller), else the
   * fallback.
   *
   * @param modelId — The model ID.
   * @returns The resolved context size.
   */
  override async getContextSize(modelId: string): Promise<number> {
    const overridden = this.findOverrideForModel(modelId)?.contextSize;
    if (overridden && overridden > 0) return overridden;

    try {
      const entry = await this.entryOf(modelId);
      return entry?.context_length ?? entry?.ctx_size ?? FALLBACK_CTX;
    } catch {
      return FALLBACK_CTX;
    }
  }

  /**
   * Lists the account's online nodes (`GET /api/v1/nodes`).
   *
   * Never throws: discovery is a convenience on top of the platform
   * provider, and a failed fetch must not take the scan down.
   *
   * @param client — ApiClient pointed at the platform with the platform key.
   * @param timeout — Optional request timeout in ms.
   * @returns The online nodes, or an empty list.
   */
  static async discoverNodes(
    client: ApiClient,
    timeout?: number,
  ): Promise<PlatformNode[]> {
    let raw: unknown;
    try {
      raw = await client.get<unknown>("/api/v1/nodes", timeout);
    } catch {
      return [];
    }
    if (!Array.isArray(raw)) return [];

    const nodes: PlatformNode[] = [];
    for (const item of raw) {
      if (typeof item !== "object" || item === null) continue;
      const node = item as Record<string, unknown>;
      const nodeId = nonEmpty(node.node_id);
      const status = nonEmpty(node.status) ?? "offline";
      if (!nodeId || status !== "online") continue;
      nodes.push({
        nodeId,
        name: nonEmpty(node.name) ?? nodeId.slice(0, 8),
        endpoint: nonEmpty(node.endpoint),
        status,
      });
    }
    return nodes;
  }

  /**
   * Provider ID for a node: `krasichki-<slug>`, where the slug is the
   * kebab-cased node name plus six hex digits of the node id. The hash
   * keeps two nodes with the same name apart.
   *
   * @param node — The node.
   * @returns The provider ID.
   */
  static nodeProviderId(node: PlatformNode): string {
    const base =
      node.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "") || "node";
    const hash = createHash("sha256")
      .update(node.nodeId)
      .digest("hex")
      .slice(0, 6);
    return `${PLATFORM_PROVIDER_ID}-${base}-${hash}`;
  }

  /**
   * Server options for one node: same platform URL and key, plus the
   * `x-node-id` header that pins every request to that node.
   *
   * @param platform — Options of the platform server itself.
   * @param node — The node to pin to.
   * @returns Options for the node's own provider.
   */
  static nodeOptions(
    platform: ServerOptions,
    node: PlatformNode,
  ): ServerOptions {
    return {
      ...platform,
      customId: PlatformServer.nodeProviderId(node),
      customName: node.name,
      nodeId: node.nodeId,
      headers: { ...(platform.headers ?? {}), [NODE_HEADER]: node.nodeId },
      // Node providers are leaves: they never fan out again.
      nodes: false,
    };
  }

  /** The `/v1/models` entry of one model, from the cached fetch. */
  private async entryOf(modelId: string): Promise<DataProperty | undefined> {
    const { data } = await this.fetchModels();
    return data.find((entry) => entry.id === modelId);
  }

  /** The platform's `state` for a model, or `undefined` when unknown. */
  private async stateOf(modelId: string): Promise<string | undefined> {
    try {
      return (await this.entryOf(modelId))?.state;
    } catch {
      return undefined;
    }
  }

  /** Configured warm-up wait, falling back to the built-in default. */
  private async warmupTimeout(): Promise<number> {
    const configured = await this.resolver.resolveWarmupTimeout?.();
    return configured && configured > 0 ? configured : DEFAULT_WARMUP_TIMEOUT;
  }
}

/** Trimmed non-empty string, or `undefined`. */
function nonEmpty(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Reads the platform's error envelope (`{"error": "..."}`) for a failed
 * response, rendered as `: detail` for the caller's message.
 */
async function errorDetail(response: Response): Promise<string> {
  try {
    const body = await response.text();
    if (!body) return "";
    try {
      const parsed = JSON.parse(body) as { error?: unknown };
      if (typeof parsed.error === "string" && parsed.error.trim())
        return `: ${parsed.error.trim()}`;
    } catch {
      /* not JSON — fall through to the raw body */
    }
    return `: ${body.slice(0, 200).trim()}`;
  } catch {
    return "";
  }
}
