import type { DataProperty, ModelsEndpoint } from "./endpoints/models";
import type { PropsEndpoint } from "./endpoints/props";
import type { ServerStatus } from "../enums/serverStatus";
import type { ModelOverride } from "./settings";

/**
 * Minimal settings resolver for {@link Server}, `ServerChannel`, and
 * `Model`. Decouples all components from `SettingsService` —
 * consumers depend on this interface, not on the settings service.
 * Implemented by `SettingsService`.
 */
export interface ServerSettingsResolver {
  /**
   * Maximum time (ms) for server verification and SSE support probe.
   */
  resolveServerTimeout(): Promise<number>;
  /**
   * Time (ms) between status checks during load/unload.
   */
  resolvePollingInterval(): Promise<number>;
  /**
   * Maximum time (ms) to wait for model loading before giving up.
   */
  resolvePollingTimeout(): Promise<number>;
  /**
   * Maximum time (ms) to wait for a cold platform model to warm up.
   * Optional: absent means {@link DEFAULT_WARMUP_TIMEOUT}.
   */
  resolveWarmupTimeout?(): Promise<number>;
  /**
   * Resolves the API key stored for a provider ID.
   */
  resolveApiKey(providerId: string): string;
  /**
   * Resolves the values of a server's custom headers (literal, `$VAR`,
   * `${VAR}`, or `!command`). `$VAR` resolves against the provider's
   * credential `env` first, then `process.env`.
   * Headers that can't be resolved are left out; returns `undefined`
   * when none remain.
   */
  resolveHeaders(
    providerId: string,
    headers?: Record<string, string>,
  ): Record<string, string> | undefined;
  /**
   * Resolves whether SSE is enabled for model loading.
   */
  resolveEnableSSE(): Promise<boolean>;
}

/**
 * Which client a server entry speaks.
 *
 * - `plain` (default) — a llama.cpp-family server (single, router, legacy,
 *   llama-swap) or any OpenAI-compatible endpoint.
 * - `krasichki` — the krasichki.ru platform: one URL (`krasichkiSettings.url`)
 *   and one key (`krasichkiSettings.key`) for every node behind it.
 */
export type ServerKind = "plain" | "krasichki";

/**
 * Identity of a server endpoint.
 *
 * Persisted counterpart: {@link KrasichkiServer} (`krasichkiSettings.servers`),
 * whose `url`/`id`/`name` map onto these fields.
 */
export interface ServerOptions {
  /**
   * Base URL of the server (e.g. "http://127.0.0.1:9931", or
   * "https://krasichki.ru" for the platform).
   */
  baseUrl: string;
  /**
   * Client kind. Absent means `plain`.
   */
  kind?: ServerKind;
  /**
   * Platform only: node to pin every request to (`x-node-id`). Absent means
   * the platform picks the node.
   */
  nodeId?: string;
  /**
   * Platform only: pre-resolved API key. The platform key comes from
   * `krasichkiSettings.key`, not from the per-server credential store.
   */
  apiKey?: string;
  /**
   * Platform only: register one provider per online node. Defaults to true.
   */
  nodes?: boolean;
  /**
   * Custom provider ID; falls back to a URL-based one.
   */
  customId?: string;
  /**
   * Custom provider name suffix; falls back to the base URL.
   */
  customName?: string;
  /**
   * Custom HTTP headers from `krasichkiSettings.servers`, as written in the
   * settings (unresolved). Resolve them with
   * {@link ServerSettingsResolver.resolveHeaders}.
   */
  headers?: Record<string, string>;
  /**
   * Per-model overrides resolved from `krasichkiSettings.servers`. See
   * {@link ModelOverride} for the fallback semantics of each field.
   */
  overrides?: Record<string, ModelOverride>;
  /**
   * Model filter resolved from `krasichkiSettings.servers[].models`. See
   * {@link KrasichkiServer.models} for the semantics.
   */
  models?: string[];
  /**
   * Platform only: this node's model entries from `/api/v1/model-catalog`.
   * They complement `/v1/models` for node providers: an application key
   * sees only published models there, which can be a subset of what the
   * node actually holds.
   */
  nodeModels?: DataProperty[];
}

/**
 * Result of the shared health/auth/props probe ({@link Server.probe}).
 *
 * `models`/`props` are the parsed endpoint bodies, set only when the probe
 * reaches `READY`: `models` is always the `/v1/models` payload then, while
 * `props` stays undefined when the fetch failed (404 on servers without
 * `/props`, HTML from an SPA catch-all).
 */
export interface ProbeResult {
  /** The classified server status. */
  status: ServerStatus;
  /** Parsed `/v1/models` body when `status` is READY. */
  models?: ModelsEndpoint;
  /** Parsed `/props` body when `status` is READY and the fetch succeeded. */
  props?: PropsEndpoint;
}
