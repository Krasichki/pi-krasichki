import type { ServerChannel } from "../../src/sse/serverChannel";
import type { SSECallback, SSEEvent } from "../../src/sse/types";
import { vi } from "vitest";

/**
 * Minimal ServerChannel mock — stubs the public API and exposes a
 * `modelCallbacks` Map so tests can grab handlers and emit events.
 */
export const createMockServerChannel = (): ServerChannel => {
  const modelCallbacks = new Map<string, SSECallback[]>();

  return {
    probeSSE: vi.fn(async () => true),
    subscribeToProgress: vi.fn((modelId: string, callback: SSECallback) => {
      const callbacks = modelCallbacks.get(modelId) ?? [];
      callbacks.push(callback);
      modelCallbacks.set(modelId, callbacks);
      return () => {
        const list = modelCallbacks.get(modelId);
        if (list) {
          const idx = list.indexOf(callback);
          if (idx !== -1) list.splice(idx, 1);
        }
      };
    }),
    subscribeToStatus: vi.fn(
      (_modelId: string) =>
        new Promise<{ status: string; exit_code?: number }>(() => {}),
    ),
    disconnect: vi.fn(),
  } as unknown as ServerChannel;
};

/**
 * Dispatches an SSE event to a model's subscriber in the mock channel.
 * Returns true if a handler was found and called.
 */
export const dispatchToMockChannel = (
  channel: ServerChannel,
  event: SSEEvent,
): boolean => {
  // Access the internal modelCallbacks via the mock's subscribeToProgress
  // We need to cast to access the internals
  const mock = channel as unknown as {
    modelCallbacks?: Map<string, SSECallback[]>;
  };
  const callbacks = mock.modelCallbacks?.get(event.model);
  if (callbacks) {
    for (const cb of callbacks) cb(event);
    return true;
  }
  // Also try wildcard
  const wildcard = mock.modelCallbacks?.get("*");
  if (wildcard && event.model !== "*") {
    for (const cb of wildcard) cb(event);
    return true;
  }
  return false;
};
