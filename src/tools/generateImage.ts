import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type {
  AgentToolResult,
  AgentToolUpdateCallback,
  ExtensionToolContext,
  ToolDefinition,
} from "@earendil-works/pi-coding-agent";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import type { ImageApi, ImageContent, ImageModel } from "@earendil-works/pi-ai";
import { Type, type Static } from "typebox";
import { PLATFORM_PROVIDER_ID } from "../constants";
import type { SettingsService } from "../settings/settings";

/**
 * `generate_image` — text-to-image through the image models this extension
 * registers with pi.
 *
 * The tool's shape (prompt plus optional size, count, seed, save mode and
 * timeout; a text summary and the image blocks in the result; a timestamped
 * file per image) follows `@ssweens/pi-image-gen` (MIT) — see the
 * attribution in `README.md` and `NOTICE.md`. What is ours: the models come
 * from the platform catalogue instead of a static list, and the request goes
 * through pi's registry, so a node provider pins it to that node.
 */

/** Seconds one generation may take when nothing says otherwise. */
const DEFAULT_TIMEOUT_SECONDS = 600;

const SAVE_MODES = ["none", "project", "global", "custom"] as const;
type SaveMode = (typeof SAVE_MODES)[number];

const PARAMETERS = Type.Object({
  prompt: Type.String({ description: "What the image should show." }),
  model: Type.Optional(
    Type.String({
      description:
        "Image model as `provider/id` or a bare id. Defaults to " +
        "`krasichkiSettings.imageModel`, else the first available image model.",
    }),
  ),
  size: Type.Optional(
    Type.String({ description: "Pixel size, e.g. `1024x1024` (default)." }),
  ),
  aspectRatio: Type.Optional(
    Type.String({
      description:
        "Aspect ratio used when `size` is absent: `1:1`, `16:9`, `9:16`, `4:3`, `3:4`, `3:2`, `2:3`.",
    }),
  ),
  n: Type.Optional(Type.Number({ description: "How many images. Default 1." })),
  seed: Type.Optional(
    Type.Number({ description: "Seed, for an image that repeats." }),
  ),
  negativePrompt: Type.Optional(
    Type.String({ description: "What the image should avoid." }),
  ),
  save: Type.Optional(
    Type.String({
      description:
        "Where to write the files: `project` (default), `global`, `custom` or `none`.",
    }),
  ),
  saveDir: Type.Optional(
    Type.String({ description: "Directory for `save: custom`." }),
  ),
  timeout: Type.Optional(
    Type.Number({
      description: `Seconds before giving up. Default ${DEFAULT_TIMEOUT_SECONDS}.`,
    }),
  ),
});

type Params = Static<typeof PARAMETERS>;

export interface Details {
  provider: string;
  model: string;
  api: string;
  size?: string;
  aspectRatio?: string;
  savedPaths: string[];
  saveMode: SaveMode;
}

function parseSaveMode(value: string | undefined, fallback: SaveMode): SaveMode {
  if (value === undefined) return fallback;
  if ((SAVE_MODES as readonly string[]).includes(value))
    return value as SaveMode;
  throw new Error(
    `Unknown save mode "${value}" — use one of ${SAVE_MODES.join(", ")}.`,
  );
}

/** Directory a save mode writes into; `undefined` when nothing is written. */
function outputDirOf(
  mode: SaveMode,
  saveDir: string | undefined,
  cwd: string,
): string | undefined {
  if (mode === "project") return join(cwd, ".pi", "generated-images");
  if (mode === "global") return join(getAgentDir(), "generated-images");
  if (mode === "custom") {
    if (!saveDir?.trim())
      throw new Error(
        'save: "custom" needs saveDir (or krasichkiSettings.imageSaveDir).',
      );
    return saveDir;
  }
  return undefined;
}

function imageExtension(mimeType: string): string {
  const lower = mimeType.toLowerCase();
  if (lower.includes("jpeg") || lower.includes("jpg")) return "jpg";
  if (lower.includes("gif")) return "gif";
  if (lower.includes("webp")) return "webp";
  return "png";
}

async function saveImage(
  image: ImageContent,
  outputDir: string,
): Promise<string> {
  await mkdir(outputDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const path = join(
    outputDir,
    `image-${stamp}-${randomUUID().slice(0, 8)}.${imageExtension(image.mimeType)}`,
  );
  await writeFile(path, Buffer.from(image.data, "base64"));
  return path;
}

function describe(models: readonly ImageModel<ImageApi>[]): string {
  return models.map((model) => `${model.provider}/${model.id}`).join(", ");
}

/**
 * Picks the image model: the requested one, else the configured default,
 * else the first available — a node provider before the generic platform
 * entry, which only repeats what the nodes already serve.
 */
async function resolveImageModel(
  ctx: ExtensionToolContext,
  wanted: string | undefined,
): Promise<ImageModel<ImageApi>> {
  const available = await ctx.modelRegistry.getAvailableOfType("image");
  const models =
    available.length > 0 ? available : ctx.modelRegistry.getModelsOfType("image");

  if (models.length === 0)
    throw new Error(
      "No image model is available. Publish one on krasichki.ru, or check the key this session uses.",
    );

  if (wanted) {
    const slash = wanted.indexOf("/");
    const match =
      slash === -1
        ? models.find((model) => model.id === wanted)
        : models.find(
            (model) =>
              model.provider === wanted.slice(0, slash) &&
              model.id === wanted.slice(slash + 1),
          );
    if (!match)
      throw new Error(
        `Unknown image model "${wanted}". Available: ${describe(models)}`,
      );
    return match;
  }

  return [...models].sort(
    (a, b) =>
      Number(a.provider === PLATFORM_PROVIDER_ID) -
      Number(b.provider === PLATFORM_PROVIDER_ID),
  )[0];
}

/**
 * Builds the `generate_image` tool.
 *
 * @param settings — Settings service, for the configured defaults.
 * @returns The tool definition to register with pi.
 */
export function createGenerateImageTool(
  settings: Pick<SettingsService, "getKrasichkiSettings">,
): ToolDefinition<typeof PARAMETERS, Details> {
  return {
    name: "generate_image",
    label: "Generate image",
    description:
      "Generate an image from a text prompt with an image model of the krasichki platform. " +
      "Returns the image itself and, unless save is `none`, the path it was written to.",
    parameters: PARAMETERS,

    async execute(
      _toolCallId: string,
      params: Params,
      signal: AbortSignal | undefined,
      onUpdate: AgentToolUpdateCallback<Details> | undefined,
      ctx: ExtensionToolContext,
    ): Promise<AgentToolResult<Details>> {
      const configured = await settings.getKrasichkiSettings();
      const model = await resolveImageModel(
        ctx,
        params.model ?? configured.imageModel,
      );

      const mode = parseSaveMode(
        params.save,
        parseSaveMode(configured.imageSave, "project"),
      );
      const outputDir = outputDirOf(
        mode,
        params.saveDir ?? configured.imageSaveDir,
        ctx.cwd,
      );

      const timeoutMs =
        (params.timeout ?? configured.imageTimeout ?? DEFAULT_TIMEOUT_SECONDS) *
        1000;
      const timeout = AbortSignal.timeout(timeoutMs);
      const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;

      onUpdate?.({
        content: [
          {
            type: "text",
            text: `Generating with ${model.provider}/${model.id}…`,
          },
        ],
        details: {
          provider: model.provider,
          model: model.id,
          api: model.api,
          size: params.size,
          aspectRatio: params.aspectRatio,
          savedPaths: [],
          saveMode: mode,
        },
      });

      const result = await ctx.modelRegistry.generateImages(
        model,
        { input: [{ type: "text", text: params.prompt }] },
        {
          signal: combined,
          // The extras travel in `metadata`: it is the documented field, so
          // no host drops them on the way to the provider.
          metadata: {
            size: params.size,
            aspectRatio: params.aspectRatio,
            n: params.n,
            seed: params.seed,
            negativePrompt: params.negativePrompt,
          },
        },
      );

      const images = result.output.filter(
        (block): block is ImageContent => block.type === "image",
      );
      if (result.stopReason !== "stop" || images.length === 0)
        throw new Error(
          result.errorMessage ?? "image generation returned no image",
        );

      const savedPaths: string[] = [];
      if (outputDir) {
        for (const image of images)
          savedPaths.push(await saveImage(image, outputDir));
      }

      const summary = [
        `Generated ${images.length} image${images.length === 1 ? "" : "s"} with ${model.provider}/${model.id}.`,
      ];
      if (savedPaths.length > 0)
        summary.push(`Saved to: ${savedPaths.join(", ")}`);

      return {
        content: [
          { type: "text", text: summary.join(" ") },
          ...images.map((image) => ({
            type: "image" as const,
            data: image.data,
            mimeType: image.mimeType,
          })),
        ],
        details: {
          provider: model.provider,
          model: model.id,
          api: model.api,
          size: params.size,
          aspectRatio: params.aspectRatio,
          savedPaths,
          saveMode: mode,
        },
      };
    },
  };
}
