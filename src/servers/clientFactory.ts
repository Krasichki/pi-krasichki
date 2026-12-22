import { ApiClient, ApiError } from "../api/client";
import { ENDPOINT_PREFIX, PLATFORM_MIN_TIMEOUT } from "../constants";
import { ServerStatus } from "../enums/serverStatus";
import type { ModelsEndpoint } from "../interfaces/endpoints/models";
import type { ServerOptions, ServerSettingsResolver } from "../interfaces/server";
import { ServerIds } from "../utils/serverIds";
import { Server } from "./server";
import { PlatformServer, type PlatformNode } from "./platformServer";

/**
 * Builds the HTTP client for one server option set.
 *
 * The platform key arrives pre-resolved in `options.apiKey` (one key for
 * the gateway and every node provider); plain servers go through the
 * credential store — custom ID first, then the URL-derived ID, see
 * {@link ServerIds.resolveKey}.
 *
 * @param resolver — Settings resolver for keys and custom headers.
 * @param options — Server configuration.
 * @param fetchFn — Optional custom fetch implementation (tests).
 * @returns A client bound to that server.
 */
export function createApiClient(
  resolver: ServerSettingsResolver,
  options: ServerOptions,
  fetchFn?: typeof globalThis.fetch,
): ApiClient {
  return new ApiClient({
    baseUrl: options.baseUrl,
    getApiKey: () =>
      options.apiKey ??
      ServerIds.resolveKey(
        (id) => resolver.resolveApiKey(id),
        options.baseUrl,
        options.customId,
      ),
    getPollingInterval: () => resolver.resolvePollingInterval(),
    fetchFn,
    getHeaders: () =>
      resolver.resolveHeaders(
        ServerIds.resolve(options.baseUrl, options.customId),
        options.headers,
      ),
  });
}

/**
 * Effective timeout for a platform call: the configured `serverTimeout`
 * when it is generous enough, never below {@link PLATFORM_MIN_TIMEOUT}.
 *
 * @param timeout — The configured timeout, or undefined for none.
 * @returns The timeout to use (undefined stays undefined).
 */
export function platformTimeout(timeout?: number): number | undefined {
  return timeout === undefined
    ? undefined
    : Math.max(timeout, PLATFORM_MIN_TIMEOUT);
}

/**
 * Readiness probe for the platform: it answers neither `/health` nor
 * `/props`, so `/v1/models` doubles as the health check.
 *
 * @param client — ApiClient pointed at the platform.
 * @param timeout — Optional timeout in ms.
 * @returns READY with the parsed catalog, or the failure status.
 */
export async function probePlatform(
  client: ApiClient,
  timeout?: number,
): Promise<{ status: ServerStatus; models?: ModelsEndpoint }> {
  try {
    const models = await client.get<ModelsEndpoint>(
      `${ENDPOINT_PREFIX}/models`,
      platformTimeout(timeout),
    );
    if (!Array.isArray(models?.data))
      return { status: ServerStatus.UNREACHABLE };
    return { status: ServerStatus.READY, models };
  } catch (err) {
    if (err instanceof ApiError && err.type === "authentication")
      return { status: ServerStatus.UNAUTHORIZED };
    return {
      status: Server.isTimeout(err)
        ? ServerStatus.TIMEOUT
        : ServerStatus.UNREACHABLE,
    };
  }
}

/**
 * Creates one provider per online node of a platform server entry.
 *
 * Every node provider talks to the same gateway with the same key and
 * differs only by its `x-node-id` header, so a session — or a subagent —
 * can pin a model to a node the same way it picks a model.
 *
 * Never throws: discovery is a convenience on top of the platform provider,
 * and a failed node fetch must not fail the scan.
 *
 * @param resolver — Settings resolver for keys and polling config.
 * @param options — Platform server options (`kind: "krasichki"`).
 * @param timeout — Optional timeout in ms for the node-list fetch.
 * @param fetchFn — Optional custom fetch implementation.
 * @returns One server per online node; empty when disabled or unreadable.
 */
export async function createPlatformNodeServers(
  resolver: ServerSettingsResolver,
  options: ServerOptions,
  timeout?: number,
  fetchFn?: typeof globalThis.fetch,
): Promise<Server[]> {
  // Only the platform entry itself fans out, and only when asked to.
  if (options.kind !== "krasichki" || options.nodes === false || options.nodeId)
    return [];

  const client = createApiClient(resolver, options, fetchFn);
  const effectiveTimeout = platformTimeout(timeout);
  let nodes: PlatformNode[];
  try {
    nodes = await PlatformServer.discoverNodes(client, effectiveTimeout);
  } catch {
    return [];
  }
  if (nodes.length === 0) return [];
  const catalog = await PlatformServer.discoverCatalog(client, effectiveTimeout);

  return nodes.map((node) => {
    const nodeOptions = PlatformServer.nodeOptions(options, node);
    const nodeModels = catalog.get(node.nodeId);
    if (nodeModels?.length) nodeOptions.nodeModels = nodeModels;
    return new PlatformServer(
      resolver,
      nodeOptions,
      createApiClient(resolver, nodeOptions, fetchFn),
    );
  });
}
