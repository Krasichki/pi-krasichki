import type {
  AssistantImages,
  ImageApi,
  ImageContent,
  ImageModel,
  ImagesContext,
  ImagesOptions,
  ProviderImages,
} from "@earendil-works/pi-ai";

/**
 * Image generation through the platform gateway's OpenAI-compatible
 * `POST /v1/images/generations`, which the node answers with
 * `{ created, data: [{ b64_json }] }`.
 *
 * The shape of the request (prompt, size, count, seed, negative prompt) and
 * the way the answer is turned into image blocks follow `@ssweens/pi-image-gen`
 * (MIT) — see the attribution in `README.md` and `NOTICE.md`.
 */

/** Where an image request goes and how it authenticates. */
export interface GatewayImagesTarget {
  /** OpenAI-compatible API base, `/v1` included. */
  baseUrl: string;
  /** Key sent as `Authorization: Bearer …`. */
  apiKey: string;
  /** Extra headers — the `x-node-id` pin on a node provider. */
  headers?: Record<string, string>;
}

/** Aspect ratios mapped onto pixel sizes, as the OpenAI images API takes them. */
const ASPECT_SIZES: Readonly<Record<string, string>> = {
  "1:1": "1024x1024",
  "16:9": "1536x1024",
  "9:16": "1024x1536",
  "4:3": "1536x1024",
  "3:4": "1024x1536",
  "3:2": "1536x1024",
  "2:3": "1024x1536",
};

/** Default when neither a size nor an aspect ratio is asked for. */
const DEFAULT_SIZE = "1024x1024";

/** Request options plus the extras the tool passes through `metadata`. */
type RequestOptions = ImagesOptions & Record<string, unknown>;

function readString(source: Record<string, unknown>, ...keys: string[]) {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === "string" && value.trim().length > 0) return value;
  }
  return undefined;
}

function readNumber(source: Record<string, unknown>, ...keys: string[]) {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
  }
  return undefined;
}

/**
 * The extras a caller may attach: directly on the options, or under
 * `metadata` for hosts that only forward the documented fields.
 */
function extras(options?: RequestOptions): Record<string, unknown> {
  const metadata = options?.metadata;
  return {
    ...(metadata && typeof metadata === "object" ? metadata : {}),
    ...(options ?? {}),
  };
}

/** The prompt is every text block of the context, joined. */
function promptOf(context: ImagesContext): string {
  return context.input
    .filter((block): block is { type: "text"; text: string } =>
      block.type === "text",
    )
    .map((block) => block.text)
    .join("\n")
    .trim();
}

function failure(
  model: ImageModel<ImageApi>,
  stopReason: "error" | "aborted",
  errorMessage: string,
): AssistantImages {
  return {
    api: model.api,
    provider: model.provider,
    model: model.id,
    output: [],
    stopReason,
    errorMessage,
    timestamp: Date.now(),
  };
}

async function imageFromUrl(
  url: string,
  doFetch: typeof globalThis.fetch,
  signal?: AbortSignal,
): Promise<ImageContent> {
  const response = await doFetch(url, { signal });
  if (!response.ok)
    throw new Error(`image url ${url} answered HTTP ${response.status}`);
  const mimeType = response.headers.get("content-type") ?? "image/png";
  const buffer = Buffer.from(await response.arrayBuffer());
  return { type: "image", data: buffer.toString("base64"), mimeType };
}

/**
 * Builds the images implementation a provider registers under
 * {@link IMAGE_API}.
 *
 * @param target — API base, key and headers of that provider.
 * @returns The `ProviderImages` pi dispatches image requests to.
 */
export function createGatewayImages(
  target: GatewayImagesTarget,
): ProviderImages {
  return {
    async generateImages(model, context, options) {
      const prompt = promptOf(context);
      if (!prompt)
        return failure(model, "error", "image generation needs a text prompt");

      const extra = extras(options as RequestOptions | undefined);
      const size =
        readString(extra, "size") ??
        ASPECT_SIZES[readString(extra, "aspectRatio") ?? ""] ??
        DEFAULT_SIZE;
      const count = Math.max(1, Math.trunc(readNumber(extra, "n") ?? 1));
      const seed = readNumber(extra, "seed");
      const negativePrompt = readString(
        extra,
        "negativePrompt",
        "negative_prompt",
      );

      const body: Record<string, unknown> = { model: model.id, prompt, n: count, size };
      if (seed !== undefined) body.seed = seed;
      if (negativePrompt !== undefined) body.negative_prompt = negativePrompt;

      const doFetch = options?.fetch ?? globalThis.fetch;
      let response: Response;
      try {
        response = await doFetch(`${target.baseUrl}/images/generations`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${options?.apiKey ?? target.apiKey}`,
            "Content-Type": "application/json",
            ...(target.headers ?? {}),
          },
          body: JSON.stringify(body),
          signal: options?.signal,
        });
      } catch (error) {
        const aborted = error instanceof Error && error.name === "AbortError";
        return failure(
          model,
          aborted ? "aborted" : "error",
          error instanceof Error ? error.message : String(error),
        );
      }

      if (!response.ok) {
        const detail = (await response.text().catch(() => "")).slice(0, 300);
        return failure(
          model,
          "error",
          `image generation failed (HTTP ${response.status}): ${detail.trim()}`,
        );
      }

      let payload: { data?: Array<{ b64_json?: string; url?: string }> };
      try {
        payload = (await response.json()) as typeof payload;
      } catch (error) {
        return failure(
          model,
          "error",
          `image generation returned no JSON: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }

      const output: ImageContent[] = [];
      for (const item of payload.data ?? []) {
        if (typeof item?.b64_json === "string" && item.b64_json.length > 0) {
          output.push({
            type: "image",
            data: item.b64_json,
            mimeType: "image/png",
          });
          continue;
        }
        if (typeof item?.url === "string" && item.url.length > 0) {
          try {
            output.push(
              await imageFromUrl(item.url, doFetch, options?.signal),
            );
          } catch (error) {
            return failure(
              model,
              "error",
              error instanceof Error ? error.message : String(error),
            );
          }
        }
      }

      if (output.length === 0)
        return failure(model, "error", "the model returned no image data");

      return {
        api: model.api,
        provider: model.provider,
        model: model.id,
        output,
        stopReason: "stop",
        timestamp: Date.now(),
      };
    },
  };
}
