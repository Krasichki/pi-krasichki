/** The possible modes of a model server */
export enum Mode {
  ROUTER = "router",
  SINGLE = "single",
  LEGACY = "legacy",
  LLAMASWAP = "llama-swap",
  GENERIC = "generic",
  /** krasichki.ru platform gateway (routes to nodes, loads on demand) */
  KRASICHKI = "krasichki",
}
