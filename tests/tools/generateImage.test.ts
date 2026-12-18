import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AgentToolUpdateCallback,
  ExtensionToolContext,
} from "@earendil-works/pi-coding-agent";
import type { ImageApi, ImageModel } from "@earendil-works/pi-ai";
import type { KrasichkiSettings } from "../../src/interfaces/settings";
import {
  createGenerateImageTool,
  type Details,
} from "../../src/tools/generateImage";

const PNG = Buffer.from("89504e470d0a1a0a", "hex"); // a PNG signature, enough to compare

const imageModel = (provider: string, id: string) =>
  ({
    id,
    name: id,
    api: "krasichki-images",
    provider,
    type: "image",
    input: ["text"],
    output: ["image"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  }) as unknown as ImageModel<ImageApi>;

const images = (count = 1) => ({
  api: "krasichki-images",
  provider: "krasichki",
  model: "flux3-image-klein-q8",
  output: Array.from({ length: count }, () => ({
    type: "image" as const,
    data: PNG.toString("base64"),
    mimeType: "image/png",
  })),
  stopReason: "stop" as const,
  timestamp: 0,
});

/** Recorded `generateImages` calls, typed for the assertions below. */
const callsOf = (fn: ReturnType<typeof vi.fn>) =>
  fn.mock.calls as unknown as Array<
    [
      ImageModel<ImageApi>,
      { input: { type: string; text: string }[] },
      { metadata?: Record<string, unknown> },
    ]
  >;

interface Harness {
  ctx: ExtensionToolContext;
  generateImages: ReturnType<typeof vi.fn>;
  onUpdate: AgentToolUpdateCallback<Details>;
}

const harness = (
  available: ImageModel<ImageApi>[],
  generateImages: ReturnType<typeof vi.fn>,
  cwd: string,
): Harness => ({
  ctx: {
    cwd,
    modelRegistry: {
      getAvailableOfType: vi.fn(async () => available),
      getModelsOfType: vi.fn(() => available),
      generateImages,
    },
  } as unknown as ExtensionToolContext,
  generateImages,
  onUpdate: vi.fn() as unknown as AgentToolUpdateCallback<Details>,
});

const toolFor = (settings: KrasichkiSettings = {}) =>
  createGenerateImageTool({ getKrasichkiSettings: async () => settings });

let cwd: string;

beforeEach(async () => {
  cwd = await mkdtemp(join(tmpdir(), "krasichki-image-"));
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("generate_image", () => {
  it("takes the first available image model, a node before the platform", async () => {
    const generateImages = vi.fn(async () => images());
    const { ctx, onUpdate } = harness(
      [
        imageModel("krasichki", "flux3-image-klein-q8"),
        imageModel("krasichki-gen-glebtv-ru-0b47d2", "flux3-image-klein-q8"),
      ],
      generateImages,
      cwd,
    );

    await toolFor().execute("call", { prompt: "a red fox" }, undefined, onUpdate, ctx);

    expect(callsOf(generateImages)[0][0].provider).toBe(
      "krasichki-gen-glebtv-ru-0b47d2",
    );
  });

  it("honours an explicit model as provider/id and as a bare id", async () => {
    const generateImages = vi.fn(async () => images());
    const available = [
      imageModel("krasichki", "moss-image-sft"),
      imageModel("krasichki-ws-gleb-tv-5a6d3b", "flux3-image-klein-q8"),
    ];

    await toolFor().execute(
      "call",
      { prompt: "fox", model: "krasichki-ws-gleb-tv-5a6d3b/flux3-image-klein-q8" },
      undefined,
      undefined,
      harness(available, generateImages, cwd).ctx,
    );
    await toolFor().execute(
      "call",
      { prompt: "fox", model: "moss-image-sft" },
      undefined,
      undefined,
      harness(available, generateImages, cwd).ctx,
    );

    expect(callsOf(generateImages)[0][0].provider).toBe(
      "krasichki-ws-gleb-tv-5a6d3b",
    );
    expect(callsOf(generateImages)[1][0].id).toBe("moss-image-sft");
  });

  it("falls back to the configured default model", async () => {
    const generateImages = vi.fn(async () => images());
    const { ctx } = harness(
      [
        imageModel("krasichki", "moss-image-sft"),
        imageModel("krasichki", "flux3-image-klein-q8"),
      ],
      generateImages,
      cwd,
    );

    await toolFor({ imageModel: "flux3-image-klein-q8" }).execute(
      "call",
      { prompt: "fox" },
      undefined,
      undefined,
      ctx,
    );

    expect(callsOf(generateImages)[0][0].id).toBe("flux3-image-klein-q8");
  });

  it("says so when no image model is available", async () => {
    const { ctx } = harness([], vi.fn(), cwd);

    await expect(
      toolFor().execute("call", { prompt: "fox" }, undefined, undefined, ctx),
    ).rejects.toThrow(/No image model is available/);
  });

  it("says which models exist when the requested one does not", async () => {
    const { ctx } = harness([imageModel("krasichki", "moss-image-sft")], vi.fn(), cwd);

    await expect(
      toolFor().execute(
        "call",
        { prompt: "fox", model: "nope" },
        undefined,
        undefined,
        ctx,
      ),
    ).rejects.toThrow(/krasichki\/moss-image-sft/);
  });

  it("passes the extras through metadata", async () => {
    const generateImages = vi.fn(async () => images());
    const { ctx } = harness(
      [imageModel("krasichki", "moss-image-sft")],
      generateImages,
      cwd,
    );

    await toolFor().execute(
      "call",
      {
        prompt: "a red fox",
        size: "768x768",
        aspectRatio: "4:3",
        n: 2,
        seed: 7,
        negativePrompt: "blurry",
      },
      undefined,
      undefined,
      ctx,
    );

    const [model, context, options] = callsOf(generateImages)[0];
    expect(model.id).toBe("moss-image-sft");
    expect(context.input).toEqual([{ type: "text", text: "a red fox" }]);
    expect(options.metadata).toEqual({
      size: "768x768",
      aspectRatio: "4:3",
      n: 2,
      seed: 7,
      negativePrompt: "blurry",
    });
  });

  it("writes the images under the project and returns them", async () => {
    const generateImages = vi.fn(async () => images(2));
    const { ctx } = harness(
      [imageModel("krasichki", "moss-image-sft")],
      generateImages,
      cwd,
    );

    const result = await toolFor().execute(
      "call",
      { prompt: "fox" },
      undefined,
      undefined,
      ctx,
    );

    const dir = join(cwd, ".pi", "generated-images");
    const files = await readdir(dir);
    expect(files).toHaveLength(2);
    expect(await readFile(join(dir, files[0]))).toEqual(PNG);

    expect(result.details.savedPaths).toHaveLength(2);
    expect(result.details.saveMode).toBe("project");
    expect(result.content.filter((block) => block.type === "image")).toHaveLength(2);
    expect(result.content[0]).toMatchObject({ type: "text" });
  });

  it("writes nothing when saving is off", async () => {
    const generateImages = vi.fn(async () => images());
    const { ctx } = harness(
      [imageModel("krasichki", "moss-image-sft")],
      generateImages,
      cwd,
    );

    const result = await toolFor().execute(
      "call",
      { prompt: "fox", save: "none" },
      undefined,
      undefined,
      ctx,
    );

    expect(result.details.savedPaths).toEqual([]);
    await expect(readdir(join(cwd, ".pi"))).rejects.toThrow();
  });

  it("needs a directory for a custom save", async () => {
    const { ctx } = harness(
      [imageModel("krasichki", "moss-image-sft")],
      vi.fn(async () => images()),
      cwd,
    );

    await expect(
      toolFor().execute(
        "call",
        { prompt: "fox", save: "custom" },
        undefined,
        undefined,
        ctx,
      ),
    ).rejects.toThrow(/saveDir/);
  });

  it("rejects an unknown save mode", async () => {
    const { ctx } = harness(
      [imageModel("krasichki", "moss-image-sft")],
      vi.fn(async () => images()),
      cwd,
    );

    await expect(
      toolFor().execute(
        "call",
        { prompt: "fox", save: "somewhere" },
        undefined,
        undefined,
        ctx,
      ),
    ).rejects.toThrow(/Unknown save mode/);
  });

  it("fails with the reason the generation gave", async () => {
    const generateImages = vi.fn(async () => ({
      ...images(),
      output: [],
      stopReason: "error" as const,
      errorMessage: "image generation failed (HTTP 404): model not published",
    }));
    const { ctx } = harness(
      [imageModel("krasichki", "moss-image-sft")],
      generateImages,
      cwd,
    );

    await expect(
      toolFor().execute("call", { prompt: "fox" }, undefined, undefined, ctx),
    ).rejects.toThrow(/model not published/);
  });
});
