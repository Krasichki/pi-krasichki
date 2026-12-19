import { describe, expect, it } from "vitest";
import type { DataProperty } from "../../src/interfaces/endpoints/models";
import { reportsOutput, resolveModalities } from "../../src/utils/modalities";

const entry = (extra: Partial<DataProperty>): DataProperty => ({
  id: "m",
  object: "model",
  owned_by: "test",
  created: 0,
  ...extra,
});

describe("resolveModalities", () => {
  it("reads the OpenAI shape", () => {
    const modalities = resolveModalities(
      entry({
        architecture: {
          input_modalities: ["text", "image"],
          output_modalities: ["text"],
        },
      }),
    );
    expect(modalities).toEqual({
      input: ["text", "image"],
      output: ["text"],
    });
  });

  it("reads the top-level fields the platform catalog uses", () => {
    const modalities = resolveModalities(
      entry({
        input_modalities: ["text", "image"],
        output_modalities: ["image"],
      }),
    );
    expect(modalities).toEqual({
      input: ["text", "image"],
      output: ["image"],
    });
  });

  it("prefers architecture over the top-level fields", () => {
    const modalities = resolveModalities(
      entry({
        architecture: { input_modalities: ["text"] },
        input_modalities: ["text", "image"],
      }),
    );
    expect(modalities.input).toEqual(["text"]);
  });

  it("falls back to the top-level field when architecture omits one side", () => {
    const modalities = resolveModalities(
      entry({
        architecture: { input_modalities: ["text", "image"] },
        output_modalities: ["image"],
      }),
    );
    expect(modalities).toEqual({
      input: ["text", "image"],
      output: ["image"],
    });
  });

  it("drops words pi has no counterpart for", () => {
    const modalities = resolveModalities(
      entry({ architecture: { input_modalities: ["text", "audio"] } }),
    );
    expect(modalities.input).toEqual(["text"]);
  });

  it("treats silence as text in, text out", () => {
    expect(resolveModalities(entry({}))).toEqual({
      input: ["text"],
      output: ["text"],
    });
    expect(
      resolveModalities(
        entry({ architecture: { input_modalities: [], output_modalities: [] } }),
      ),
    ).toEqual({ input: ["text"], output: ["text"] });
    expect(resolveModalities(undefined)).toEqual({
      input: ["text"],
      output: ["text"],
    });
  });
});

describe("reportsOutput", () => {
  it("is true when either dialect names an output", () => {
    expect(
      reportsOutput(entry({ architecture: { output_modalities: ["image"] } })),
    ).toBe(true);
    expect(reportsOutput(entry({ output_modalities: ["text"] }))).toBe(true);
  });

  it("is false when the entry says nothing or says nothing useful", () => {
    expect(reportsOutput(entry({}))).toBe(false);
    expect(
      reportsOutput(entry({ architecture: { output_modalities: [] } })),
    ).toBe(false);
    expect(reportsOutput(undefined)).toBe(false);
  });
});
