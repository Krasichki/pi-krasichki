import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiClient } from "../../src/api/client";
import {
  DEFAULT_WARMUP_TIMEOUT,
  FALLBACK_CTX,
  NODE_HEADER,
  PLATFORM_PROVIDER_ID,
} from "../../src/constants";
import { Mode } from "../../src/enums/mode";
import { Status } from "../../src/enums/status";
import type { ServerOptions } from "../../src/interfaces/server";
import { Model } from "../../src/models/model";
import { PlatformServer } from "../../src/servers/platformServer";
import { createPlatformNodeServers } from "../../src/servers/clientFactory";
import { makeResolverStub } from "../mocks/settings";

/** A response body the platform could plausibly send. */
type Reply = { status?: number; body?: unknown; text?: string };

/**
 * Fetch stub: routes by pathname and records every call. The body of a
 * reply is JSON unless `text` is given.
 */
function makeFetch(replies: Record<string, Reply | ((url: string, init?: RequestInit) => Reply)>) {
  const calls: Array<{ url: string; method: string; body?: string; headers: Record<string, string> }> = [];
  const fetchFn = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const href = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const { pathname } = new URL(href);
    calls.push({
      url: pathname,
      method: init?.method ?? "GET",
      body: typeof init?.body === "string" ? init.body : undefined,
      headers: (init?.headers ?? {}) as Record<string, string>,
    });
    const entry = replies[pathname];
    if (entry === undefined) {
      return new Response(JSON.stringify({ error: "not_found" }), { status: 404 });
    }
    const reply = typeof entry === "function" ? entry(href, init) : entry;
    const status = reply.status ?? 200;
    const payload = reply.text ?? JSON.stringify(reply.body ?? {});
    return new Response(payload, {
      status,
      headers: { "content-type": "application/json" },
    });
  });
  return { fetchFn: fetchFn as unknown as typeof globalThis.fetch, calls };
}

const platformOptions: ServerOptions = {
  baseUrl: "https://krasichki.ru",
  kind: "krasichki",
  customId: PLATFORM_PROVIDER_ID,
  customName: "platform",
  apiKey: "kk_test",
  nodes: true,
};

const createServer = (
  fetchFn: typeof globalThis.fetch,
  options: Partial<ServerOptions> = {},
  resolver = makeResolverStub(),
) => {
  const opts = { ...platformOptions, ...options };
  const client = new ApiClient({
    baseUrl: opts.baseUrl,
    getApiKey: () => opts.apiKey!,
    getPollingInterval: async () => 10,
    getHeaders: () => resolver.resolveHeaders(opts.customId ?? "", opts.headers),
    fetchFn,
  });
  return new PlatformServer(resolver, opts, client);
};

const catalog = (models: Array<Record<string, unknown>>) => ({
  object: "list",
  data: models,
});

describe("PlatformServer", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("reports the krasichki mode", () => {
    const { fetchFn } = makeFetch({});
    expect(createServer(fetchFn).mode).toBe(Mode.KRASICHKI);
  });

  describe("getModelName", () => {
    it("prefers the override, then the platform name, then the id", () => {
      const { fetchFn } = makeFetch({});
      const server = createServer(fetchFn, {
        overrides: { over: { name: "Override" } },
      });
      const named = new Model({ id: "qwen4-35b", name: "Qwen4-35B-A3B" } as never, server);
      const overridden = new Model({ id: "over-model" } as never, server);
      const bare = new Model({ id: "unnamed" } as never, server);

      expect(server.getModelName(named)).toBe("Qwen4-35B-A3B");
      expect(server.getModelName(overridden)).toBe("Override");
      expect(server.getModelName(bare)).toBe("unnamed");
    });
  });

  describe("getModelStatus", () => {
    it("maps hot → LOADED and cold → UNLOADED", async () => {
      const { fetchFn } = makeFetch({
        "/v1/models": {
          body: catalog([
            { id: "hot-model", state: "hot" },
            { id: "cold-model", state: "cold" },
          ]),
        },
      });
      const server = createServer(fetchFn);

      expect(await server.getModelStatus("hot-model")).toBe(Status.LOADED);
      expect(await server.getModelStatus("cold-model")).toBe(Status.UNLOADED);
    });

    it("maps offline and unknown models → FAILED", async () => {
      const { fetchFn } = makeFetch({
        "/v1/models": {
          body: catalog([
            { id: "gone", state: "offline" },
            { id: "mystery" },
          ]),
        },
      });
      const server = createServer(fetchFn);

      expect(await server.getModelStatus("gone")).toBe(Status.FAILED);
      expect(await server.getModelStatus("mystery")).toBe(Status.FAILED);
      expect(await server.getModelStatus("absent")).toBe(Status.FAILED);
    });

    it("fails rather than throws when the platform is unreachable", async () => {
      const { fetchFn } = makeFetch({});
      expect(await createServer(fetchFn).getModelStatus("m")).toBe(Status.FAILED);
    });
  });

  describe("loadModel", () => {
    it("warms a cold model with a one-token completion", async () => {
      const { fetchFn, calls } = makeFetch({
        "/v1/models": { body: catalog([{ id: "m", state: "cold" }]) },
        "/v1/chat/completions": {
          body: { choices: [{ message: { content: "p" } }] },
        },
      });
      const server = createServer(fetchFn);

      await server.loadModel("m");

      const post = calls.find((c) => c.method === "POST");
      expect(post?.url).toBe("/v1/chat/completions");
      expect(JSON.parse(post!.body!)).toEqual({
        model: "m",
        messages: [{ role: "user", content: "ping" }],
        max_tokens: 1,
        stream: false,
      });
    });

    it("reports the model as loaded afterwards, even though the platform still says cold", async () => {
      const { fetchFn } = makeFetch({
        "/v1/models": { body: catalog([{ id: "m", state: "cold" }]) },
        "/v1/chat/completions": { body: { choices: [] } },
      });
      const server = createServer(fetchFn);

      await server.loadModel("m");

      expect(await server.getModelStatus("m")).toBe(Status.LOADED);
    });

    it("does nothing when the model already answers hot", async () => {
      const { fetchFn, calls } = makeFetch({
        "/v1/models": { body: catalog([{ id: "m", state: "hot" }]) },
      });
      const server = createServer(fetchFn);

      await server.loadModel("m");

      expect(calls.some((c) => c.method === "POST")).toBe(false);
    });

    it("surfaces the platform's error text when loading is refused", async () => {
      const { fetchFn } = makeFetch({
        "/v1/models": { body: catalog([{ id: "m", state: "cold" }]) },
        "/v1/chat/completions": {
          status: 404,
          body: { error: "Модель m не опубликована" },
        },
      });
      const server = createServer(fetchFn);

      await expect(server.loadModel("m")).rejects.toThrow(
        /Model loading failed: m \(HTTP 404: Модель m не опубликована\)/,
      );
    });

    it("reports a timeout with the configured wait", async () => {
      const { fetchFn } = makeFetch({
        "/v1/models": { body: catalog([{ id: "m", state: "cold" }]) },
        "/v1/chat/completions": () => {
          const err = new Error("The operation was aborted due to timeout");
          err.name = "TimeoutError";
          throw err;
        },
      });
      const server = createServer(
        fetchFn,
        {},
        makeResolverStub({ resolveWarmupTimeout: vi.fn(async () => 1234) }),
      );

      await expect(server.loadModel("m")).rejects.toThrow(
        "Model loading timed out after 1234 ms: m",
      );
    });

    it("falls back to the default warm-up wait when unconfigured", async () => {
      const { fetchFn } = makeFetch({
        "/v1/models": { body: catalog([{ id: "m", state: "cold" }]) },
        "/v1/chat/completions": () => {
          const err = new Error("aborted");
          err.name = "AbortError";
          throw err;
        },
      });
      const server = createServer(
        fetchFn,
        {},
        makeResolverStub({ resolveWarmupTimeout: undefined }),
      );

      await expect(server.loadModel("m")).rejects.toThrow(
        `Model loading timed out after ${DEFAULT_WARMUP_TIMEOUT} ms: m`,
      );
    });
  });

  describe("unloadModel", () => {
    it("never contacts the platform and forgets the local warm-up record", async () => {
      const { fetchFn, calls } = makeFetch({
        "/v1/models": { body: catalog([{ id: "m", state: "cold" }]) },
        "/v1/chat/completions": { body: { choices: [] } },
      });
      const server = createServer(fetchFn);
      await server.loadModel("m");
      const before = calls.length;

      await server.unloadModel("m");

      expect(calls.length).toBe(before);
      expect(await server.getModelStatus("m")).toBe(Status.UNLOADED);
    });
  });

  describe("getCapabilities", () => {
    it("prefers the override", async () => {
      const { fetchFn } = makeFetch({});
      const server = createServer(fetchFn, {
        overrides: { m: { capabilities: ["text", "image"] } },
      });
      expect(await server.getCapabilities("m")).toEqual(["text", "image"]);
    });

    it("reads architecture from /v1/models when present", async () => {
      const { fetchFn } = makeFetch({
        "/v1/models": {
          body: catalog([
            { id: "m", architecture: { input_modalities: ["text", "image"] } },
          ]),
        },
      });
      expect(await createServer(fetchFn).getCapabilities("m")).toEqual([
        "text",
        "image",
      ]);
    });

    it("reads top-level modalities (the platform catalog dialect)", async () => {
      const { fetchFn } = makeFetch({
        "/v1/models": {
          body: catalog([{ id: "m", input_modalities: ["text", "image"] }]),
        },
      });
      expect(await createServer(fetchFn).getCapabilities("m")).toEqual([
        "text",
        "image",
      ]);
    });

    it("prefers architecture over the top-level fields", async () => {
      const { fetchFn } = makeFetch({
        "/v1/models": {
          body: catalog([
            {
              id: "m",
              architecture: { input_modalities: ["text"] },
              input_modalities: ["text", "image"],
            },
          ]),
        },
      });
      expect(await createServer(fetchFn).getCapabilities("m")).toEqual(["text"]);
    });

    it("defaults to text when the platform reports nothing", async () => {
      const { fetchFn } = makeFetch({
        "/v1/models": { body: catalog([{ id: "m" }]) },
      });
      expect(await createServer(fetchFn).getCapabilities("m")).toEqual(["text"]);
    });
  });

  describe("getContextSize", () => {
    it("prefers the override", async () => {
      const { fetchFn } = makeFetch({});
      const server = createServer(fetchFn, { overrides: { m: { contextSize: 8192 } } });
      expect(await server.getContextSize("m")).toBe(8192);
    });

    it("uses context_length, then ctx_size, then the fallback", async () => {
      const { fetchFn } = makeFetch({
        "/v1/models": {
          body: catalog([
            { id: "big", context_length: 524288, ctx_size: 131072 },
            { id: "small", ctx_size: 32768 },
            { id: "bare" },
          ]),
        },
      });
      const server = createServer(fetchFn);

      expect(await server.getContextSize("big")).toBe(524288);
      expect(await server.getContextSize("small")).toBe(32768);
      expect(await server.getContextSize("bare")).toBe(FALLBACK_CTX);
    });
  });

  describe("getThinkingLevelMap", () => {
    it("supports every level — the platform reports no caps to narrow against", async () => {
      const { fetchFn } = makeFetch({});
      const map = await createServer(fetchFn).getThinkingLevelMap("m");
      expect(map).toEqual({
        minimal: "minimal",
        low: "low",
        medium: "medium",
        high: "high",
        xhigh: "xhigh",
        max: "max",
      });
    });
  });

  describe("node providers", () => {
    const nodes = {
      "/api/v1/nodes": {
        body: [
          {
            node_id: "4234f71bf7f440a3b76446ef0df166a5",
            name: "ws.gleb.tv",
            status: "online",
            endpoint: "https://studio.rscx.ru",
          },
          {
            node_id: "ab63e634ba5e4f959913f3705ec3100a",
            name: "gen.glebtv.ru",
            status: "online",
            endpoint: "https://kra.rscx.ru",
          },
          { node_id: "dead", name: "offline-node", status: "offline" },
        ],
      },
    };

    it("lists only online nodes", async () => {
      const { fetchFn } = makeFetch(nodes);
      const client = new ApiClient({
        baseUrl: platformOptions.baseUrl,
        getApiKey: () => "kk_test",
        getPollingInterval: async () => 10,
        getHeaders: () => undefined,
        fetchFn,
      });

      const list = await PlatformServer.discoverNodes(client);

      expect(list.map((n) => n.name)).toEqual(["ws.gleb.tv", "gen.glebtv.ru"]);
      expect(list[0].nodeId).toBe("4234f71bf7f440a3b76446ef0df166a5");
    });

    it("returns an empty list when the node endpoint is unavailable", async () => {
      const { fetchFn } = makeFetch({});
      const client = new ApiClient({
        baseUrl: platformOptions.baseUrl,
        getApiKey: () => "kk_test",
        getPollingInterval: async () => 10,
        getHeaders: () => undefined,
        fetchFn,
      });
      expect(await PlatformServer.discoverNodes(client)).toEqual([]);
    });

    it("builds a stable provider id from the name and the node id", () => {
      expect(
        PlatformServer.nodeProviderId({
          nodeId: "4234f71bf7f440a3b76446ef0df166a5",
          name: "ws.gleb.tv",
          status: "online",
        }),
      ).toBe("krasichki-ws-gleb-tv-5a6d3b");
    });

    it("keeps two nodes with the same name apart", () => {
      const a = PlatformServer.nodeProviderId({
        nodeId: "aaaa",
        name: "gpu",
        status: "online",
      });
      const b = PlatformServer.nodeProviderId({
        nodeId: "bbbb",
        name: "gpu",
        status: "online",
      });
      expect(a).not.toBe(b);
    });

    it("pins node options with the x-node-id header", () => {
      const options = PlatformServer.nodeOptions(platformOptions, {
        nodeId: "node-1",
        name: "ws.gleb.tv",
        status: "online",
      });

      expect(options.headers).toEqual({ [NODE_HEADER]: "node-1" });
      expect(options.nodeId).toBe("node-1");
      expect(options.customName).toBe("ws.gleb.tv");
      expect(options.nodes).toBe(false);
      expect(options.apiKey).toBe("kk_test");
      expect(options.baseUrl).toBe("https://krasichki.ru");
    });

    it("creates one server per online node and sends the pin header on requests", async () => {
      const { fetchFn, calls } = makeFetch({
        ...nodes,
        "/v1/models": { body: catalog([{ id: "m", state: "cold" }]) },
      });
      // Real resolveHeaders resolves literal values (a node id has no `$`)
      const resolver = makeResolverStub({
        resolveHeaders: vi.fn((_id: string, headers?: Record<string, string>) =>
          headers && Object.keys(headers).length > 0 ? headers : undefined,
        ),
      });

      const servers = await createPlatformNodeServers(
        resolver,
        platformOptions,
        undefined,
        fetchFn,
      );

      expect(servers).toHaveLength(2);
      expect(servers[0].baseUrl).toBe("https://krasichki.ru");
      await servers[0].initialize();
      const modelsCall = calls.find((c) => c.url === "/v1/models");
      expect(modelsCall?.headers[NODE_HEADER]).toBe(
        "4234f71bf7f440a3b76446ef0df166a5",
      );
    });

    it("reads per-node models from /api/v1/model-catalog", async () => {
      const { fetchFn } = makeFetch({
        "/api/v1/model-catalog": {
          body: {
            models: [
              {
                id: "qwen4",
                name: "Qwen4-35B-A3B",
                quant: "FITQ-4.0bpw",
                ctx_size: 524288,
                kind: "llm",
                engine: "llamacpp",
                implementation: "maya",
                state: "cold",
                nodes: [
                  {
                    node_id: "4234f71bf7f440a3b76446ef0df166a5",
                    status: "online",
                    loadable: true,
                    loaded: false,
                    level: "manage",
                    name: "Qwen4-35B-A3B",
                    quant: "FITQ-4.0bpw",
                    ctx_size: 131072,
                  },
                  {
                    node_id: "ab63e634ba5e4f959913f3705ec3100a",
                    status: "online",
                    loadable: true,
                    loaded: false,
                    level: "view",
                    ctx_size: 524288,
                  },
                ],
              },
              {
                id: "pending",
                kind: "llm",
                state: "cold",
                nodes: [
                  {
                    node_id: "4234f71bf7f440a3b76446ef0df166a5",
                    status: "online",
                    loadable: false,
                    need_download: true,
                    level: "manage",
                  },
                ],
              },
            ],
          },
        },
      });
      const client = new ApiClient({
        baseUrl: platformOptions.baseUrl,
        getApiKey: () => "kk_test",
        getPollingInterval: async () => 10,
        getHeaders: () => undefined,
        fetchFn,
      });

      const catalog = await PlatformServer.discoverCatalog(client);
      const first = catalog.get("4234f71bf7f440a3b76446ef0df166a5");
      expect(first?.map((model) => model.id)).toEqual(["qwen4"]);
      expect(first?.[0]).toMatchObject({
        kind: "llm",
        engine: "llamacpp",
        implementation: "maya",
        quant: "FITQ-4.0bpw",
        ctx_size: 131072,
        state: "cold",
      });
      // `view` cannot use the node, and an unloadable model is not offered.
      expect(catalog.has("ab63e634ba5e4f959913f3705ec3100a")).toBe(false);
    });

    it("merges node catalog chat models that /v1/models hides from an application key", async () => {
      const nodeId = "4234f71bf7f440a3b76446ef0df166a5";
      const { fetchFn } = makeFetch({
        ...nodes,
        "/v1/models": {
          body: catalog([
            { id: "flux", kind: "image", state: "cold" },
          ]),
        },
        "/api/v1/model-catalog": {
          body: {
            models: [
              {
                id: "qwen4",
                name: "Qwen4-35B-A3B",
                kind: "llm",
                engine: "llamacpp",
                state: "cold",
                nodes: [
                  {
                    node_id: nodeId,
                    status: "online",
                    loadable: true,
                    loaded: false,
                    level: "manage",
                    ctx_size: 131072,
                  },
                ],
              },
            ],
          },
        },
      });
      const resolver = makeResolverStub({
        resolveHeaders: vi.fn((_id: string, headers?: Record<string, string>) =>
          headers && Object.keys(headers).length > 0 ? headers : undefined,
        ),
      });

      const servers = await createPlatformNodeServers(
        resolver,
        platformOptions,
        undefined,
        fetchFn,
      );
      const node = servers.find((server) => server.nodeId === nodeId)!;
      await node.initialize();

      expect(node.models.map((model) => [model.id, model.role])).toEqual([
        ["flux", "image"],
        ["qwen4", "chat"],
      ]);
      expect(await node.getContextSize("qwen4")).toBe(131072);
      expect(await node.getModelStatus("qwen4")).toBe(Status.UNLOADED);
    });

    it("does not fan out when nodes are disabled or the entry is a node itself", async () => {
      const { fetchFn, calls } = makeFetch(nodes);
      const disabled = await createPlatformNodeServers(
        makeResolverStub(),
        { ...platformOptions, nodes: false },
        undefined,
        fetchFn,
      );
      const leaf = await createPlatformNodeServers(
        makeResolverStub(),
        { ...platformOptions, nodeId: "n" },
        undefined,
        fetchFn,
      );
      expect(disabled).toEqual([]);
      expect(leaf).toEqual([]);
      expect(calls).toEqual([]);
    });
  });
});
