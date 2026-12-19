import type {
  ModelCost,
  OpenAICompletionsCompat,
  SamplingParams,
  SamplingParamsByThinkingLevel,
} from "@earendil-works/pi-ai";
import type { SortBy } from "./sortBy";

/**
 * Per-model overrides applied on top of what the server reports.
 * Every field is optional — absent fields fall back to detection/defaults.
 */
export interface ModelOverride {
  /**
   * Override the model's display name, replacing the alias-based name
   * reported by the server. When absent, falls back to the first alias
   * (or the model ID).
   */
  name?: string;
  /**
   * Override the quantization shown for the model (`FITQ-4.0bpw`,
   * `UD-IQ4_XS`). A field of its own: the display name stays free of it.
   */
  quant?: string;
  /**
   * Override the engine shown for the model (`maya`, `llama.cpp`, …).
   */
  engine?: string;
  /**
   * Per-model token pricing. All four cost fields are optional —
   * unspecified fields default to zero.
   */
  cost?: Partial<ModelCost>;
  /**
   * Pi capabilities for the model. When present, **fully replaces** the
   * capabilities detected from the server (no merging).
   */
  capabilities?: ("text" | "image")[];
  /**
   * Whether the model is a reasoning model. When absent, defaults to `true`.
   */
  reasoning?: boolean;
  /**
   * Override the model's context size (in tokens), replacing the value
   * autodetected from the server. When absent or `0`, falls back to
   * detection (then `FALLBACK_CTX`).
   */
  contextSize?: number;
  /**
   * Override the maximum number of tokens the model can generate. When
   * absent, falls back to the context size detected from the server.
   */
  maxTokens?: number;
  /**
   * OpenAI-compatible provider compatibility settings. Merged with any
   * provider-level compat when the model is registered with Pi.
   */
  compat?: Partial<OpenAICompletionsCompat>;
  /**
   * Sampling parameters always sent with requests to this model.
   */
  samplingParams?: SamplingParams;
  /**
   * Sampling parameters keyed by thinking level; merged with
   * `samplingParams` when a level is selected.
   */
  samplingParamsByThinkingLevel?: SamplingParamsByThinkingLevel;
}

/**
 * A description of a server in the "krasichkiSettings" key
 */
export interface KrasichkiServer {
  /**
   * The URL of the llama.cpp server. Must be the bare origin — the
   * OpenAI-compatible API is assumed under `/v1` (see {@link ENDPOINT_PREFIX}).
   */
  url: string;
  /**
   * Custom provider ID for this server.
   */
  id?: string;
  /**
   * Custom display name for this server.
   */
  name?: string;
  /**
   * Extra HTTP headers sent with every request to this server, e.g. for
   * authentication with a reverse proxy or access gateway. Values accept
   * the same formats as the `key` of a credential entry: a literal,
   * `$VAR` / `${VAR}`, or `!command`. `$VAR` resolves against the `env`
   * stored with this server's credential first, then `process.env` — keep
   * secrets there rather than writing them in the settings file.
   * Headers whose value can't be resolved are omitted.
   *
   * These take precedence over the headers the extension sets itself,
   * including `Authorization`.
   */
  headers?: Record<string, string>;
  /**
   * Per-model overrides for this server. Keys are **prefix filters** —
   * a model ID matches if it starts with the key. When multiple patterns
   * match, the **longest (most specific) match wins**.
   *
   * All fields of an override are optional — absent fields fall back to
   * detection (`capabilities`) or defaults (`reasoning: true`, zero costs).
   *
   * Example:
   * ```json
   * {
   *   "llama": { "cost": { "input": 0.01, "output": 0.02 } },
   *   "llama-3": { "reasoning": false },
   *   "llama-3-8b": {
   *     "name": "Llama 3 8B",
   *     "cost": { "input": 0.2, "output": 0.6, "cacheRead": 0.01 },
   *     "capabilities": ["text", "image"]
   *   }
   * }
   * }
   * ```
   *
   * For model `"llama-3-8b"`:
   * - `"llama"` matches → cost `{ input: 0.01, output: 0.02 }`
   * - `"llama-3"` matches → reasoning `false`
   * - `"llama-3-8b"` matches → cost + capabilities fully replaced
   * - **Winner**: `"llama-3-8b"` (longest match)
   */
  overrides?: Record<string, ModelOverride>;
  /**
   * Which models from this server to expose to Pi, mirroring pi's
   * `defaultTools` semantics but with the server's reported model list as
   * the implicit default (and without `+name` — a model can't be added if
   * the server doesn't report it):
   *
   * | Setting | Base | Result |
   * |---|---|---|
   * | absent | reported | all reported models |
   * | `[]` | — | zero models (provider registered, empty) |
   * | `["m1", "m2"]` | plain entries | only `m1`, `m2` (allowlist replaces reported) |
   * | `["-m1"]` | reported | reported minus `m1` (blocklist) |
   * | `["m1", "-m2"]` | plain entries | `["m1"]` (`-m2` no-op — plain entries replace the reported list) |
   *
   * Matching is by exact model ID at initialize time. Entries that match
   * nothing are dropped with a warning; a malformed array (a `+name` or
   * non-string entry) is ignored wholesale — all reported models kept —
   * also with a warning.
   */
  models?: string[];
}

/**
 * The main configuration interface for this extension
 *
 * E.g.:
 *
 * {
 *   "servers": [{
 *     "id": "server-a",
 *     "name": "Server A",
 *     "url": "http://localhost:9931"
 *   }],
 *   "reactToModelSelect": true
 *   "autoloadOnMessage": false
 *   "sortBy": "asc"
 * }
}
 */
export interface KrasichkiSettings {
  /**
   * Base URL of the krasichki.ru platform (e.g. `https://krasichki.ru`).
   *
   * When set, the platform becomes a server of its own: its models are
   * loaded and unloaded through the platform with {@link key}, and every
   * online node of the account is registered as a separate provider so a
   * session (or a subagent) can pick a node explicitly.
   */
  url?: string;
  /**
   * Platform API key: a literal, `$VAR`, or `!command`. Prefer `$VAR`
   * (e.g. `$KRASICHKI_KEY`) or an `auth.json` credential over a literal.
   * Falls back to the `KRASICHKI_KEY` environment variable and then to the
   * credential stored for the `krasichki` provider.
   */
  key?: string;
  /**
   * Whether to register one provider per online platform node.
   * @default true
   */
  nodes?: boolean;
  /**
   * Maximum time (ms) to wait for a cold platform model to warm up.
   * @default 600000
   */
  warmupTimeout?: number;
  /**
   * List of servers to connect to.
   * @default []
   */
  servers?: KrasichkiServer[];
  /**
   * Whether to react to model selection events by loading the model.
   * @default true
   */
  reactToModelSelect?: boolean;
  /**
   * Whether to auto-load models when a message is sent.
   * @default true
   */
  autoloadOnMessage?: boolean;
  /**
   * Time (ms) between status checks during load/unload.
   * @default 500
   */
  pollingInterval?: number;
  /**
   * Maximum time (ms) to wait for model loading before giving up.
   * @default 60000
   */
  pollingTimeout?: number;
  /**
   * Timeout (ms) for server verification and SSE support probe.
   * @default 1000
   */
  serverTimeout?: number;
  /**
   * How to sort models in the /krasichki command.
   * @default "asc"
   */
  sortBy?: SortBy;
  /**
   * Whether to use SSE for model loading.
   * @default true
   */
  enableSSE?: boolean;
  /**
   * Whether to show the `[Server: <url>]` suffix in the /krasichki model list.
   * When `false`, only model names are shown without server annotations.
   * @default true
   */
  showServerUrls?: boolean;
  /**
   * Whether to show the server type, e.g. `(router)`, after the URL in the
   * `[Server: <url>]` suffix of the /krasichki model list (requires
   * `showServerUrls`).
   * @default false
   */
  showServerModes?: boolean;
  /**
   * Default image model for `generate_image`: `provider/id` or a bare id.
   * Without it the tool takes the first available image model.
   */
  imageModel?: string;
  /**
   * Where `generate_image` writes its files: `project`
   * (`<cwd>/.pi/generated-images`, the default), `global`
   * (`<agent dir>/generated-images`), `custom` (with {@link imageSaveDir})
   * or `none`.
   */
  imageSave?: "none" | "project" | "global" | "custom";
  /** Directory for `imageSave: "custom"`. */
  imageSaveDir?: string;
  /**
   * Seconds one image generation may take.
   * @default 600
   */
  imageTimeout?: number;
  /**
   * Per-model overrides for the platform provider itself (and, through it,
   * for every per-node provider the platform fans out to).
   *
   * The gateway reports a model's modalities, in `architecture` or at the
   * top level of the entry, so capabilities need no declaration. An override
   * is only for a server that names none:
   * `{ "qwen3-vl-": { "capabilities": ["text", "image"] } }`.
   *
   * Keys are prefix filters, like `servers[].overrides` — the longest match
   * wins. A `servers[]` entry's own overrides still apply to that server.
   */
  overrides?: Record<string, ModelOverride>;
}
