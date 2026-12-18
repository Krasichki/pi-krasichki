import { describe, expect, it, vi } from "vitest";
import type { ImageApi, ImageModel, ImagesContext } from "@earendil-works/pi-ai";
import { createGatewayImages } from "../../src/images/gateway";

const model = (id = "flux3-image-klein-q8") =>
  ({
    id,
    name: id,
    api: "krasichki-images",
    provider: "krasichki",
    type: "image",
    input: ["text"],
    output: ["image"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  }) as unknown as ImageModel<ImageApi>;

const target = {
  baseUrl: "https://krasichki.ru/v1",
  apiKey: "kk_test",
  headers: { "x-node-id": "node-1" },
};

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const prompt = (text: string): ImagesContext => ({
  input: [{ type: "text", text }],
});

/** One generation with the fetch stub injected the way a host injects it. */
const run = (
  fetchFn: ReturnType<typeof vi.fn>,
  input: ImagesContext,
  options: Record<string, unknown> = {},
) =>
  createGatewayImages(target).generateImages(model(), input, {
    fetch: fetchFn as unknown as typeof globalThis.fetch,
    ...options,
  });

const requestOf = (fetchFn: ReturnType<typeof vi.fn>, index = 0) =>
  fetchFn.mock.calls[index] as [string, RequestInit];

const bodyOf = (fetchFn: ReturnType<typeof vi.fn>, index = 0) =>
  JSON.parse(String(requestOf(fetchFn, index)[1].body));

describe("createGatewayImages", () => {
  it("posts an OpenAI-shaped request to /images/generations", async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse({ data: [{ b64_json: "AAA" }] }),
    );

    await run(fetchFn, prompt("a red fox"), {
      metadata: { size: "768x768", n: 2, seed: 7, negativePrompt: "blurry" },
    });

    const [url, init] = requestOf(fetchFn);
    expect(url).toBe("https://krasichki.ru/v1/images/generations");
    expect(init.method).toBe("POST");
    expect(bodyOf(fetchFn)).toEqual({
      model: "flux3-image-klein-q8",
      prompt: "a red fox",
      n: 2,
      size: "768x768",
      seed: 7,
      negative_prompt: "blurry",
    });
  });

  it("authenticates and keeps the node pin", async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse({ data: [{ b64_json: "AAA" }] }),
    );

    await run(fetchFn, prompt("a red fox"));

    const headers = new Headers(requestOf(fetchFn)[1].headers);
    expect(headers.get("authorization")).toBe("Bearer kk_test");
    expect(headers.get("content-type")).toBe("application/json");
    expect(headers.get("x-node-id")).toBe("node-1");
  });

  it("prefers a key the host resolved over the provider's own", async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse({ data: [{ b64_json: "AAA" }] }),
    );

    await run(fetchFn, prompt("fox"), { apiKey: "kk_runtime" });

    const headers = new Headers(requestOf(fetchFn)[1].headers);
    expect(headers.get("authorization")).toBe("Bearer kk_runtime");
  });

  it("maps an aspect ratio onto a pixel size, and defaults to 1024x1024", async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse({ data: [{ b64_json: "AAA" }] }),
    );

    await run(fetchFn, prompt("fox"), { metadata: { aspectRatio: "16:9" } });
    await run(fetchFn, prompt("fox"));

    expect(bodyOf(fetchFn, 0).size).toBe("1536x1024");
    expect(bodyOf(fetchFn, 1).size).toBe("1024x1024");
    expect(bodyOf(fetchFn, 1).n).toBe(1);
  });

  it("joins every text block of the context into the prompt", async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse({ data: [{ b64_json: "AAA" }] }),
    );

    await run(fetchFn, {
      input: [
        { type: "text", text: "a red fox" },
        { type: "text", text: "at sunrise" },
      ],
    });

    expect(bodyOf(fetchFn).prompt).toBe("a red fox\nat sunrise");
  });

  it("returns one image block per b64_json entry", async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse({ data: [{ b64_json: "AAA" }, { b64_json: "BBB" }] }),
    );

    const result = await run(fetchFn, prompt("fox"));

    expect(result.stopReason).toBe("stop");
    expect(result.model).toBe("flux3-image-klein-q8");
    expect(result.output).toEqual([
      { type: "image", data: "AAA", mimeType: "image/png" },
      { type: "image", data: "BBB", mimeType: "image/png" },
    ]);
  });

  it("downloads an image the node answered with a url", async () => {
    const fetchFn = vi.fn(async (url: string) => {
      if (url.endsWith("/images/generations"))
        return jsonResponse({ data: [{ url: "https://node/img.png" }] });
      return new Response(Buffer.from("bytes"), {
        status: 200,
        headers: { "content-type": "image/webp" },
      });
    });

    const result = await run(fetchFn, prompt("fox"));

    expect(result.output).toEqual([
      {
        type: "image",
        data: Buffer.from("bytes").toString("base64"),
        mimeType: "image/webp",
      },
    ]);
  });

  it("reports an HTTP failure as an error result", async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse({ error: "model not published" }, 404),
    );

    const result = await run(fetchFn, prompt("fox"));

    expect(result.stopReason).toBe("error");
    expect(result.output).toEqual([]);
    expect(result.errorMessage).toContain("HTTP 404");
    expect(result.errorMessage).toContain("model not published");
  });

  it("reports an empty answer as an error result", async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ data: [] }));

    const result = await run(fetchFn, prompt("fox"));

    expect(result.stopReason).toBe("error");
    expect(result.errorMessage).toContain("no image data");
  });

  it("refuses a context without a prompt", async () => {
    const fetchFn = vi.fn();

    const result = await run(fetchFn, { input: [] });

    expect(result.stopReason).toBe("error");
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("reports an aborted request as aborted", async () => {
    const fetchFn = vi.fn(async () => {
      const error = new Error("aborted");
      error.name = "AbortError";
      throw error;
    });

    const result = await run(fetchFn, prompt("fox"));

    expect(result.stopReason).toBe("aborted");
  });
});
