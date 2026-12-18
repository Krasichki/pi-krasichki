/**
 * This provider's base ID
 */
export const PROVIDER_PREFIX = "krasichki";

/**
 * The settings key used in project/global settings.
 */
export const SETTINGS_KEY = "krasichkiSettings";

/**
 * This provider's name
 */
export const PROVIDER_NAME = "Krasichki";

/**
 * The default API type used in Pi
 */
export const API_TYPE = "openai-completions";

/**
 * The placeholder api-key if it couldn't be resolved
 */
export const API_KEY_PLACEHOLDER = "sk-placeholder";

/**
 * Provider ID of the krasichki.ru platform itself (the gateway route: the
 * platform picks a node). Per-node providers are `${PLATFORM_PROVIDER_ID}-<slug>`.
 */
export const PLATFORM_PROVIDER_ID = "krasichki";

/**
 * Header that pins a platform-gateway request to one node.
 */
export const NODE_HEADER = "x-node-id";

/**
 * Images API id of this extension's image models.
 *
 * pi dispatches image generation on `model.api`, and an extension supplies
 * the implementation under the same id in the provider registration
 * (`images: { [IMAGE_API]: … }`). A model registered without `type` is a
 * chat model, so image models must carry `type: "image"` and this api.
 */
export const IMAGE_API = "krasichki-images";

/**
 * Floor for the platform's probe timeout. `serverTimeout` defaults to a
 * second, which is right for a llama.cpp server on localhost and far too
 * short for a cloud round trip: krasichki.ru's `/v1/models` routinely takes
 * 1-2 seconds.
 */
export const PLATFORM_MIN_TIMEOUT = 10_000;

/**
 * Default wait (ms) for a cold platform model to become ready. A cold
 * 35B checkpoint on the platform takes minutes, not seconds.
 */
export const DEFAULT_WARMUP_TIMEOUT = 600_000;

/**
 * The default URL if the resolver couldn't find it
 */
export const DEFAULT_SERVER_URL = "http://127.0.0.1:9931";

/**
 * Endpoint prefix of the OpenAI-compatible API exposed by the server.
 * Native routes (/health, /props, /models/sse, ...) live directly under the
 * server root; only OpenAI-dialect consumers (the Pi provider registration
 * and the /krasichki listing) address the API under this prefix.
 */
export const ENDPOINT_PREFIX = "/v1";

/**
 * The default context if the server didn't expose it
 */
export const FALLBACK_CTX = 128000;

/**
 * Reasoning effort levels understood by llama.cpp's chat templates, in order.
 * Serves as the full fallback set when a server can't narrow the levels for
 * a specific model.
 */
export const THINKING_LEVELS = [
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
] as const;

/**
 * Thinking budgets to send to the server, depending on user-selected level in Pi.
 */
export const THINKING_BUDGETS = {
  off: 0,
  minimal: 1024,
  low: 2048,
  medium: 8192,
  high: 16384,
  xhigh: 32768,
  max: -1,
};
